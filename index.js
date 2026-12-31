const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, 'config.env'), quiet: true });
const {
  Client, GatewayIntentBits, ChannelType, MessageFlags,
  SlashCommandBuilder, Events,
} = require('discord.js');

// true : seule la personne qui tape la commande voit l'histoire
// false : tout le salon la voit
const PRIVE = false;

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

const commande = new SlashCommandBuilder()
  .setName('histoire')
  .setDescription('Affiche une Grande Histoire')
  .addIntegerOption((o) =>
    o.setName('numero')
      .setDescription("Numéro de l'histoire")
      .setMinValue(0)
      .setRequired(true));

// Trouve le forum, quels que soient l'emoji et les séparateurs du nom
async function trouverForum(guild) {
  const salons = await guild.channels.fetch();
  return salons.find((s) =>
    s?.type === ChannelType.GuildForum &&
    s.name.toLowerCase().replace(/[^a-z]/g, '').includes('lagrandehistoire'));
}

// Vrai si le titre est "La Grande Histoire n°<numero>" (n°1 ne correspond pas à n°12)
function bonTitre(titre, numero) {
  const m = titre.match(/la\s+grande\s+histoire\s*n\s*[°ºo]?\s*(\d+)/i);
  return m !== null && Number(m[1]) === numero;
}

// Cherche dans les posts actifs, puis dans les posts archivés
async function trouverPost(forum, numero) {
  const actifs = await forum.threads.fetchActive();
  let post = actifs.threads.find((t) => bonTitre(t.name, numero));
  if (post) return post;

  let before;
  while (true) {
    const archives = await forum.threads.fetchArchived({ limit: 100, before });
    post = archives.threads.find((t) => bonTitre(t.name, numero));
    if (post) return post;
    if (!archives.hasMore || archives.threads.size === 0) return null;
    before = archives.threads.last();
  }
}

// Récupère tous les messages, du plus ancien au plus récent
async function tousLesMessages(post) {
  const messages = [];
  let before;
  while (true) {
    const lot = await post.messages.fetch({ limit: 100, before });
    messages.push(...lot.values());
    if (lot.size < 100) break;
    before = lot.last().id;
  }
  return messages.reverse();
}

// Retire les textes ||spoiler|| et les fichiers marqués spoiler
function sansSpoilers(message) {
  if (message.system) return '';
  const texte = message.content.replace(/\|\|[\s\S]+?\|\|/g, '').trim();
  const fichiers = [...message.attachments.values()]
    .filter((f) => !f.spoiler)
    .map((f) => f.url);
  return [texte, ...fichiers].filter(Boolean).join('\n');
}

// Découpe en blocs de 2000 caractères maximum (limite de Discord)
function decouper(texte, max = 2000) {
  const blocs = [];
  while (texte.length > max) {
    let coupe = texte.lastIndexOf('\n', max);
    if (coupe < max / 2) coupe = texte.lastIndexOf(' ', max);
    if (coupe < max / 2) coupe = max;
    blocs.push(texte.slice(0, coupe));
    texte = texte.slice(coupe).trimStart();
  }
  if (texte) blocs.push(texte);
  return blocs;
}

client.once(Events.ClientReady, async () => {
  try {
    await client.application.commands.set([commande.toJSON()], process.env.GUILD_ID);
    console.log(`Connecté en tant que ${client.user.tag}. La commande /histoire est prête.`);
  } catch (erreur) {
    console.error("Impossible de créer la commande. Vérifie GUILD_ID et que le bot est bien invité sur le serveur.");
    console.error(erreur.message);
    process.exit(1);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'histoire') return;

  const flags = PRIVE ? MessageFlags.Ephemeral : undefined;

  try {
    await interaction.deferReply({ flags });
    const numero = interaction.options.getInteger('numero');

    const forum = await trouverForum(interaction.guild);
    if (!forum) return await interaction.editReply('Salon forum « la-grande-histoire » introuvable.');

    // Empêche de lire un salon auquel la personne n'a pas accès
    const droits = forum.permissionsFor(interaction.member);
    if (!droits?.has(['ViewChannel', 'ReadMessageHistory'])) {
      return await interaction.editReply("Tu n'as pas accès à ce salon.");
    }

    const post = await trouverPost(forum, numero);
    if (!post) return await interaction.editReply(`La Grande Histoire n°${numero} n'existe pas.`);

    const messages = await tousLesMessages(post);
    // Met les messages à la suite, sans espace avant une virgule ou un point
    const texte = messages.map(sansSpoilers).filter(Boolean)
      .join(' ')
      .replace(/ (?=[,.…](\s|$))/g, '');
    if (!texte) return await interaction.editReply("Il n'y a rien à afficher hors spoilers.");

    const blocs = decouper(`# ${post.name}\n${texte}`);
    const allowedMentions = { parse: [] }; // évite de re-mentionner les gens

    await interaction.editReply({ content: blocs[0], allowedMentions });
    for (const bloc of blocs.slice(1)) {
      await interaction.followUp({ content: bloc, flags, allowedMentions });
    }
  } catch (erreur) {
    console.error(erreur);
    await interaction.editReply('Une erreur est survenue.').catch(() => {});
  }
});

const { DISCORD_TOKEN, GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !GUILD_ID) {
  console.error('Remplis DISCORD_TOKEN et GUILD_ID dans le fichier config.env, puis relance.');
  process.exit(1);
}

client.login(DISCORD_TOKEN).catch((erreur) => {
  if (/disallowed intents/i.test(erreur.message)) {
    console.error('Active "Message Content Intent" dans l\'onglet Bot du portail développeur.');
  } else {
    console.error('Connexion impossible (token incorrect ?) :', erreur.message);
  }
  process.exit(1);
});
