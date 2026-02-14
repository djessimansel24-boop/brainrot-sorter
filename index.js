const { Client, GatewayIntentBits, EmbedBuilder } = require("discord.js");
const http = require("http");

// ─── CONFIG ───────────────────────────────────

const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
if (!DISCORD_BOT_TOKEN) {
  console.error("FATAL: Missing DISCORD_BOT_TOKEN");
  process.exit(1);
}

// Salons source
const SOURCE_CHANNELS = new Set([
  "1468459796423508020", // #lowlight
  "1468459765414760561", // #highlight
  "1468459678886400216", // #ultralight
]);

// Salons destination par tranche (triés du plus haut au plus bas)
const VALUE_RANGES = [
  { min: 1000, channelId: "1472171990654779454", label: "1B+" },
  { min: 400, channelId: "1472171895255339098", label: "400-999M" },
  { min: 100, channelId: "1472171814774902805", label: "100-400M" },
  { min: 50, channelId: "1472171436130173091", label: "50-100M" },
];

const COLORS = {
  "1B+": 0xff0000,
  "400-999M": 0xff8c00,
  "100-400M": 0xffd700,
  "50-100M": 0x00ff00,
};

// ─── CLIENT ───────────────────────────────────

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

// ─── FONCTIONS ────────────────────────────────

/**
 * Parse "$750.00M" ou "$1.20B" → valeur en millions
 */
function parseValueToMillions(raw) {
  if (!raw) return 0;
  const clean = raw.replace(/[$,\s]/g, "").trim();
  const match = clean.match(/([\d.]+)\s*(B|M|K)?/i);
  if (!match) return 0;

  let num = parseFloat(match[1]);
  if (isNaN(num)) return 0;

  const unit = (match[2] || "M").toUpperCase();
  if (unit === "B") return num * 1000;
  if (unit === "K") return num / 1000;
  return num;
}

/**
 * Trouve la valeur la plus haute dans un message
 */
function findHighestValue(text) {
  const regex = /\$([\d,.]+\s*[BMK]?)\/s/gi;
  let highest = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    const val = parseValueToMillions(match[1]);
    if (val > highest) highest = val;
  }

  return highest;
}

/**
 * Trouve le salon destination pour une valeur
 */
function getDestination(valueInMillions) {
  for (const range of VALUE_RANGES) {
    if (valueInMillions >= range.min) return range;
  }
  return null;
}

/**
 * Extrait tout le texte d'un message (content + embeds)
 */
function getFullText(message) {
  let text = message.content || "";
  for (const embed of message.embeds) {
    if (embed.title) text += "\n" + embed.title;
    if (embed.description) text += "\n" + embed.description;
    if (embed.fields) {
      for (const field of embed.fields) {
        text += "\n" + field.name + " " + field.value;
      }
    }
  }
  return text;
}

/**
 * Récupère l'image du message
 */
function getImageUrl(message) {
  for (const embed of message.embeds) {
    if (embed.thumbnail && embed.thumbnail.url) return embed.thumbnail.url;
    if (embed.image && embed.image.url) return embed.image.url;
  }
  if (message.attachments.size > 0) {
    const first = message.attachments.first();
    if (first.contentType && first.contentType.startsWith("image/")) return first.url;
  }
  return null;
}

// ─── EVENT : MESSAGE ──────────────────────────

client.on("messageCreate", async (message) => {
  if (!SOURCE_CHANNELS.has(message.channel.id)) return;
  if (message.author.id === client.user.id) return;

  try {
    const fullText = getFullText(message);
    if (!fullText.trim()) return;

    // Trouver la valeur la plus haute du message
    const highest = findHighestValue(fullText);
    if (highest === 0) return;

    // Trouver le salon destination
    const dest = getDestination(highest);
    if (!dest) return; // Moins de 50M, on ignore

    const channel = await client.channels.fetch(dest.channelId).catch(() => null);
    if (!channel) {
      console.error(`[ERROR] Cannot find channel ${dest.channelId}`);
      return;
    }

    const imageUrl = getImageUrl(message);
    const sourceName = message.channel.name || "unknown";

    // Reconstruire le contenu du message
    const embed = new EmbedBuilder()
      .setColor(COLORS[dest.label] || 0x808080)
      .setTitle(`🐪 Brainrot — ${dest.label}`)
      .setDescription(fullText.substring(0, 4096)) // Limite Discord: 4096 chars
      .setFooter({
        text: `#${sourceName} | ${new Date().toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}`,
      })
      .setTimestamp();

    if (imageUrl) embed.setThumbnail(imageUrl);

    await channel.send({ embeds: [embed] });
    console.log(`[SORT] Highest: $${highest}M → #${channel.name} (${dest.label})`);
  } catch (err) {
    console.error("[ERROR] messageCreate:", err);
  }
});

// ─── READY ────────────────────────────────────

client.once("ready", () => {
  console.log(`✅ Bot ready: ${client.user.tag}`);
  console.log(`👀 Watching: ${SOURCE_CHANNELS.size} source channels`);
  console.log(`📤 Sorting to: ${VALUE_RANGES.length} destinations`);
});

// ─── HTTP (Render keep-alive) ─────────────────

const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({
    status: "ok",
    bot: client.user ? client.user.tag : "starting...",
    uptime: Math.floor(process.uptime()) + "s",
  }));
}).listen(PORT, () => {
  console.log(`HTTP health check on port ${PORT}`);
});

// ─── LOGIN ────────────────────────────────────

client.login(DISCORD_BOT_TOKEN);
