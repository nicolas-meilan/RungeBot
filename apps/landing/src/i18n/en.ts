import { ABOUT } from '@panel/about';
import { MICROSOFT_STORE_URL } from '../links';
import type { Messages } from './types';

export const en: Messages = {
  meta: {
    title: 'Free Twitch bot: commands, OBS alerts, and AI · RungeBot',
    description: 'Free Twitch bot with commands, OBS alerts with voice, music, and epic giveaways where your chat fights a boss. Its AI answers in chat and builds commands.',
    imageAlt: 'RungeBot: your Twitch chat, on autopilot',
  },
  header: {
    home: 'RungeBot home',
    language: 'Language',
    github: 'RungeBot on GitHub',
    discord: 'RungeBot on Discord',
    sections: 'Sections',
    menu: 'Menu',
  },
  footer: {
    license: 'License',
    contact: 'Contact',
    privacy: 'Privacy',
    terms: 'Terms',
    notAffiliated: 'RungeBot is not affiliated with or endorsed by Twitch.',
    madeIn: 'Made in Argentina for streamers everywhere.',
    comparisons: 'Comparisons',
  },
  home: {
    nav: {
      features: 'Features',
      recipes: 'Recipes',
      compare: 'Compare',
      data: 'Your data',
      faq: 'FAQ',
      donate: 'Donate',
      download: 'Download',
      guide: 'Guide',
    },
    soon: 'Coming soon',
    soonShort: 'soon',
    available: 'available',
    download: {
      macLabel: 'Download for macOS',
      linuxLabel: 'Download for Linux',
      version: 'Version {version} · {date}',
      portable: 'Portable',
      appImage: 'AppImage (other distributions)',
      linuxRequirements: 'Ubuntu / Debian · .deb · 64-bit',
      all: 'All downloads',
      unsupported: 'There is no version for {system} yet: it is coming soon.',
      mobile: 'RungeBot runs on a computer: open this page on your PC to download it.',
      smartScreen: 'Does Windows say it protected your PC?',
      smartScreenLink: 'What to do',
      storeRequirements: 'Microsoft Store · Windows 10 / 11 · 64 bits',
      installer: 'Installer (.exe)',
    },
    hero: {
      kicker: 'Your Twitch chat, on autopilot',
      title: 'Free Twitch bot: commands, OBS alerts,',
      titleShine: 'and AI.',
      lead: 'Commands, alerts with voice for OBS, music, and epic giveaways where your chat fights a boss, in one app. Ask its AI for a command, and it builds it. It runs on your own computer: free, private, and set up in minutes.',
      download: 'Download for Windows',
      requirements: 'Windows 10 / 11 · 64-bit',
      web: 'Web panel',
      guide: 'Read the guide',
      stageLabel: 'The RungeBot panel, the stream chat with the bot answering, and an alert on the OBS overlay',
      panelMenu: ['Home', 'Commands', 'Reactions', 'Events', 'Timers', 'Lists', 'Alerts', 'Music', 'Giveaways', 'Artificial Intelligence', 'Settings'],
      running: 'Bot running in #streamer',
      stream: 'Your stream',
      live: 'LIVE',
      chat: 'Stream chat',
      followAlert: '💜 Thanks for the follow, {DATA.user_name}! ✨ Great to see you here! 🎮',
    },
    features: {
      title: 'Everything your stream needs, in one app',
      lead: 'No subscriptions, no code. Edit it all from a panel built for streamers and their mods.',
      commands: {
        title: 'Commands that do more than reply',
        text: 'Write answers with variables, random picks, conditions, and calls to any API. Cooldowns, mod-only commands, and aliases are one click away.',
        ticks: ['Templates with {USER.displayName}, {random}, {if}, and lists', 'Call external APIs and use the answer in chat'],
      },
      events: {
        title: 'Every follow, sub, and raid gets noticed',
        text: 'React to follows, subscriptions, cheers, raids, and channel point rewards with chat messages, overlay alerts, and text to speech.',
        ticks: ['Twitch events and channel point redemptions', 'Timers that only run while you are live'],
        follow: 'followed',
        sub: 'subscribed for 6 months',
        raid: 'raided with 42 viewers',
      },
      botName: {
        title: 'Your bot, with any name you want',
        text: 'The bot is a Twitch account you choose: it can carry your channel\'s name, your community\'s, or be your own account. No extra fee and no fixed name to live with.',
        ticks: ['Any Twitch account you link: a second account or your own', 'With its own picture and color: chat sees your brand, not ours'],
        weather: '21° in Buenos Aires, @sofi.exe',
        join: 'add me to the queue',
        joined: 'Done, @MateoGG, you are number 4',
        caption: 'Same app, same commands: only the linked account changes.',
      },
      lists: {
        title: 'Queues, counters, and rankings without spreadsheets',
        text: 'Lists keep who plays with you next, how many times you died, the ranking of a tournament, or anything you need. Your commands read and change them.',
        playing: 'playing',
      },
      giveaways: {
        title: 'Epic giveaways: your chat fights, and the last one standing wins',
        text: 'Viewers join with a command and appear on your stream with their Twitch avatar, all of them against a boss. They fall until one is left: the winner. It is drawn at random, with the same chance for everybody.',
        ticks: ['A dragon, a kraken, an alien ship: choose the battle and try it first', 'Battle cry: the last one standing writes in the chat to win; if they are not there, the boss wins', 'It shows in the same OBS source as your alerts, with nothing to set up'],
        guide: 'How to do an epic giveaway',
        page: 'Giveaways',
        prizeLabel: 'What are you giving away?',
        prize: 'Mechanical keyboard',
        commandLabel: 'Command to join',
        command: '!join',
        cry: 'Battle cry',
        cryHint: 'The last one standing writes in the chat to land the final blow. If they do not, the boss wins.',
        open: 'Open the sign-up',
        opened: '🎁 Giveaway: Mechanical keyboard! Type !join to join.',
        fight: '⚔️ The fight begins! The last one standing wins.',
      },
      music: {
        title: 'Your chat picks the music',
        text: 'Viewers ask for YouTube songs with !sr, and they play in the same overlay you already have in OBS. You choose where the video goes, and you or your mods skip, pause, or change the volume. Its audio can go on its own track, to leave it out of your VOD.',
        ticks: ['The same commands as Nightbot: !songs, !sr, and !currentsong', 'Import your YouTube playlist, and it plays on its own between requests', 'Limits per person and per song length'],
        ask: '!sr youtu.be/…',
        page: 'Music',
        fromPlaylist: 'from your playlist',
        requestedBy: 'requested by {name}',
        queueTitle: 'Queue',
        playlistTitle: 'Playlist, if nobody asks',
        videoHere: 'The video goes here',
        playlist: ['Summer Night', 'Road South', 'Neon Lights'],
        requests: ['Slow Burn', 'No Hurry', 'Blue Vinyl', 'Rainy Afternoon'],
      },
      overlay: {
        title: 'Alerts with voice, straight into OBS',
        text: 'Design your overlay with images, videos, rich text, and text to speech, then paste one URL into OBS as a browser source. Test it from the panel before going live.',
        subAlert: '⭐ Thanks for subscribing, {DATA.user_name}! 💜 You are amazing! 🎉',
      },
      aiHelper: {
        title: 'Ask for a command, and the AI builds it',
        text: 'Write what you want in your own words, and the panel\'s assistant creates the command, the alert, the timer, or the list. No templates to learn and no code.',
        ticks: ['It checks that what it wrote works before saving it', 'It asks you before replacing or deleting anything', 'Free with Groq\'s free plan or a model on your computer'],
        guide: 'How to connect the AI',
        ask: 'Create a !dice command that rolls a number from 1 to 6',
        done: 'Done: !dice is ready to use in your chat.',
        askAlert: 'When someone raids me, thank them in chat and show a text in OBS',
        doneAlert: 'Done: the raid message and its OBS alert are on.',
      },
      ai: {
        title: 'Bring your own AI to the chat',
        text: 'Connect services such as Groq, the OpenAI API for ChatGPT models, Together AI, or Cerebras; you can also run local models with LM Studio, Ollama, or vLLM. Mention the bot and it answers in chat, or runs the right command for you.',
        guide: 'Set it up for free with Groq',
        ticks: ['Choose the provider, model, and how many messages it remembers', 'Use a hosted service or connect a model running on your computer', 'Choose what wakes it up: a bot mention or your own trigger'],
        connected: 'Connected',
        url: 'Server URL',
        apiKey: 'API key',
        model: 'Model',
      },
    },
    compare: {
      kicker: 'Why RungeBot?',
      title: 'Your bot, your alerts, your giveaways, and your AI, in one app',
      lead: 'Commands, alerts, epic giveaways, and AI in one panel, no workarounds. Free, no subscriptions.',
      caption: 'RungeBot compared with cloud chat bots such as Nightbot, Moobot, and Fossabot, and with alert apps such as StreamElements and Streamlabs',
      columns: { feature: 'Feature', us: 'RungeBot', bots: 'Cloud chat bots', alerts: 'Alert apps' },
      support: { yes: 'Yes', no: 'No', limited: 'Limited' },
      rows: [
        { label: 'Your own', highlight: 'artificial intelligence, free', detail: 'It answers in your chat and builds your commands and alerts. No cost with Groq\'s free plan or a model on your computer.', bots: 'no', alerts: 'limited' },
        { label: 'Epic giveaways:', highlight: 'your chat fights on your stream', detail: 'Every viewer fights a boss with their avatar, and the last one standing wins. Almost all the others do giveaways too, but we found a battle like this in none of them.', bots: 'no', alerts: 'no' },
        { label: 'Commands, timers, and lists', bots: 'limited', alerts: 'limited' },
        { label: 'Your bot with any name you want,', highlight: 'free', bots: 'no', alerts: 'no' },
        { label: 'OBS alerts for events and for', highlight: 'commands', bots: 'no', alerts: 'limited' },
        { label: 'Your whole channel in one file, to take anywhere', bots: 'limited', alerts: 'no' },
      ],
      note: 'Cloud chat bots: Nightbot, Moobot, and Fossabot. Alert apps: StreamElements and Streamlabs (with Cloudbot). A general comparison as of December 2026 of what each one includes, without add-ons or outside services: "Limited" means that only some have it, or only in part, and "No" that we did not find it, or not for free. Every name belongs to its owner.',
      desktopBots: 'Coming from Streamer.bot, Firebot, Mix It Up, or PhantomBot? They also run on your own computer. RungeBot brings the AI already in its panel, in English and Spanish: paste your key, ask for a command, and it builds it.',
      more: 'In detail:',
      pages: {
        'nightbot-alternative': 'Nightbot alternative',
        'streamelements-streamlabs-alternative': 'StreamElements and Streamlabs alternative',
        'streamerbot-alternative': 'Streamer.bot, Firebot, and Mix It Up alternative',
        'best-twitch-bots': 'Best Twitch bots compared',
      },
      download: 'Download it free',
      guide: 'See how a command is built',
    },
    recipes: {
      title: 'Twitch commands and alerts, ready to copy',
      lead: 'Each recipe has every step and shows how the bot answers in chat. Copy it, change the texts, and it is yours.',
      all: 'See every recipe',
      items: [
        { id: 'death-counter', tag: 'Counter', title: 'Death counter', text: 'Mods add one, and anyone can check the total.' },
        { id: 'viewer-queue', tag: 'Queue', title: 'Viewer queue', text: 'Viewers join to play with you, and mods call the next one.' },
        { id: 'follow-alert', tag: 'OBS', title: 'Follow alert', text: 'A GIF with sound and the name of each new follower.' },
        { id: 'raid-alert', tag: 'OBS + voice', title: 'Raid alert', text: 'Who arrived and with how many viewers, read aloud.' },
        { id: 'tts-command', tag: 'Voice', title: '!tts command', text: 'Your chat writes it, and your stream says it.' },
        { id: 'shoutout', tag: 'Mods', title: 'Shoutout', text: 'Recommend another channel with one command.' },
        { id: 'rotating-tips', tag: 'Timer', title: 'Automatic messages', text: 'One of your tips every 20 minutes while you are live.' },
        { id: 'groq-chat-ai', tag: 'AI', title: 'AI chat with Groq', text: 'The exact settings for a bot that talks with your viewers.' },
      ],
    },
    upcoming: {
      kicker: 'On the way',
      title: 'RungeBot is just getting started',
      lead: 'Windows and Linux are out today. This is what we are building next.',
      web: 'Web panel',
      webText: 'Your bot in the cloud: it keeps running with your PC turned off, and you manage it from any browser, on your phone or your mod\'s laptop. Same panel, nothing to install.',
      webBar: 'RungeBot · web panel',
      webPoints: ['Your PC, off', 'Edit from your phone', 'Your mods, anywhere'],
      mac: 'Native builds for Apple Silicon and Intel Macs.',
      star: 'Star the repo to hear first',
    },
    data: {
      title: 'Your data, under your control',
      lead: 'Your channel\'s commands, alerts, and Twitch logins are yours, and they stay with you.',
      points: [
        { lead: 'Everything stays on your PC.', text: 'Commands, overlays, files, and logins live in the app\'s own folder. None of it goes to our servers: only anonymous statistics, which you can turn off.' },
        { lead: 'Encrypted logins.', text: 'Twitch tokens are encrypted with AES-256, and the key is guarded by your operating system.' },
        { lead: 'Automatic backups.', text: 'One a day, the last seven kept, plus a one-click backup and a recovery key you can save.' },
        { lead: 'Take it with you.', text: 'Export your whole channel to one file and import it anywhere.' },
      ],
    },
    steps: {
      title: 'Live in three steps',
      items: [
        { title: 'Install', text: 'Download RungeBot for Windows or Linux and open it. No Node, no terminal, no config files.' },
        { title: 'Log in with Twitch', text: 'Your account is the bot from the start, and one click turns on commands, thank-yous, and alerts.' },
        { title: 'Add the overlay to OBS', text: 'When you finish we give you the link: add it as a browser source. Done.' },
      ],
    },
    faq: {
      kicker: 'Frequently asked questions',
      title: 'Questions?',
      titleShine: 'We have answers.',
      lead: 'What people ask most before installing RungeBot.',
      help: {
        title: 'Can\'t find your answer?',
        text: 'The guide covers every screen, with examples ready to copy.',
        guide: 'Read the guide',
        discord: 'Ask on Discord',
        ask: 'Report on GitHub',
      },
      items: [
        { id: 'faq-install', question: 'How do I install it?', answer: MICROSOFT_STORE_URL
          ? `On Windows, from the Microsoft Store: one click, and it updates itself. On Linux, open the .deb on Ubuntu or Debian, or use the AppImage on other distributions. Every file is also on GitHub, with its checksum; if you get the Windows installer there, which is not signed yet, Windows may ask you to confirm it with "More info" and "Run anyway".`
          : `On Windows, download the installer and open it; it is not signed yet, so Windows may ask you to confirm it with "More info" and "Run anyway". On Linux, open the .deb on Ubuntu or Debian, or use the AppImage on other distributions. The code is open on GitHub, and every release lists the checksum of each file.` },
        { question: 'Is it free?', answer: 'Yes. It is free for streamers under the PolyForm Noncommercial license. Donations help keep it going.' },
        { question: 'Is it an alternative to Nightbot, StreamElements, or Streamlabs?', answer: 'Yes. It covers what most streamers use them for: commands, timers, epic giveaways, follow, sub, and raid alerts in OBS, and text to speech, in one app. It also runs next to Nightbot, Moobot, Fossabot, Wizebot, or any other bot while you move your commands over. Unlike them, it runs on your computer, so it needs it on.' },
        { question: 'Can the AI create my commands?', answer: 'Yes. Connect an AI provider in the panel and write what you want, such as "create a !dice command that rolls a number from 1 to 6". It creates commands, events, timers, lists, and alerts, and asks you before replacing or deleting something. It can make mistakes, so check what it made.' },
        { question: 'Can my chat request songs?', answer: 'Yes. Turn on Music in the panel and your chat asks for YouTube songs with !sr and the name, or a link. They play in the overlay you already have in OBS, and you choose where the video goes. If you want, the music has its own OBS source, so its audio can go on another track.' },
        { question: 'How do the epic giveaways work?', answer: 'Write what you are giving away and choose a battle. Your chat joins with a command, and each person fights a boss in your overlay with their Twitch avatar until one is left: they win the giveaway. RungeBot draws the winner at random when the fight begins, with the same chance for everybody, and you can ask the winner to write in the chat, to know that they are there.' },
        { question: 'Do I need to know how to code?', answer: 'No. You set everything up from the panel: commands, events, timers, lists, alerts, and giveaways. Variables like {USER.displayName} are optional, and the guide has examples ready to copy.' },
        { question: 'Does it work with OBS?', answer: 'Yes. Copy your overlay URL and add it as a browser source in OBS, or in any streaming app that takes browser sources.' },
        { question: 'Does the bot have to be called RungeBot?', answer: 'No. The bot is the Twitch account you link: a new account with any name you want, or your own. RungeBot is the app that runs it; your chat sees your name, at no cost.' },
        { question: 'Can I use it alongside another bot?', answer: 'Yes. RungeBot is just another account in your chat, so it can run next to the bot you already use while you move your commands over.' },
        { question: 'Does my PC need to stay on?', answer: 'With the desktop app, the bot runs while RungeBot is open; closing the window keeps it in the tray, unless you turn off "Keep running when closed" in Settings. The web panel will run it in the cloud, so you won\'t need to.' },
        { question: 'Does the AI cost money?', answer: 'RungeBot charges nothing for it. What you may pay is the provider you choose: Groq has a free plan with usage limits, and local models have no per-call fee, but use your computer’s resources. The OpenAI API is billed separately from a ChatGPT subscription. Check each provider’s current pricing and limits.' },
      ],
    },
    cta: {
      title: 'Ready for your',
      titleShine: 'next stream?',
      text: 'Free, in English and Spanish, set up in five minutes.',
    },
    donate: {
      title: 'RungeBot is free. Help it stay that way',
      text: 'No ads and no subscriptions: it is built in spare time. If it helps your stream, buy it a coffee and help pay for the next features.',
      payPalText: 'From anywhere in the world.',
      payPalButton: 'Donate with PayPal',
      mercadoPagoText: 'Argentina only. Send to this alias:',
      copy: 'Copy',
      copied: 'Copied',
    },
  },
  notFound: {
    title: 'This page does not exist',
    text: 'The address may have changed or have a typo. Here is where you can go:',
  },
  privacy: {
    title: 'Privacy policy',
    description: 'What the RungeBot app stores, what it sends and to whom, and what this website collects.',
    updated: 'Last updated: December 26, 2026',
    intro: 'RungeBot is a chat bot and OBS overlay that you run on your own computer. This page explains what the desktop app stores, who it connects to, and what this website collects. In short: your data stays on your computer. The RungeBot project only receives anonymous usage statistics and error reports, which never include your Twitch accounts, your chat, or your settings, and which you can turn off.',
    sections: [
      {
        title: 'What the app stores, on your computer',
        paragraphs: [
          'Everything lives in the app\'s data folder (%APPDATA%\\RungeBot on Windows):',
        ],
        items: [
          'Your Twitch accounts (the broadcaster and the bot): ID, login, and their access tokens. Tokens are encrypted with AES-256-GCM, and the key is protected by your operating system.',
          'What you set up: commands, events, timers, lists, variables (encrypted too), the overlay, and the files you upload to it. If you turn on song requests, also the queue, with who asked for each song, your playlist, and your YouTube key (encrypted). Of your giveaways: the prize, the winner, and how many people took part in the last 50, and of the last one, who took part (Twitch name, ID, and avatar).',
          'Panel sessions, a log file, and a daily backup of the database (the last 7 are kept).',
        ],
      },
      {
        title: 'What the app does not do',
        paragraphs: [
          'It does not keep chat messages: it reads them to answer commands and forgets them. It has no ads, and it neither sells nor shares your data.',
        ],
      },
      {
        title: 'Anonymous statistics and errors',
        paragraphs: [
          'To know how many people use RungeBot, which features they use, and what fails, the app sends anonymous usage statistics and error reports to PostHog (PostHog Cloud, in the European Union), the service the project reads them in. Nothing is sent until an account accepts these terms in the panel, which tells you about it, and you can turn it off at any time. What is sent:',
        ],
        items: [
          'Two random identifiers, created on your computer and unrelated to Twitch: one for the installation and one for each account. They show how many installations and channels are active, not who you are.',
          'The app version, how it runs (desktop, web, or server), the operating system and its architecture, and the panel language.',
          'Counts, once a day per channel: how many commands, events, timers, lists, and overlay elements are set up; how many commands ran, events arrived, and alerts showed that day; whether the channel was live or the bot paused; and the platform (Twitch today).',
          'Which panel pages are opened and which actions are used (for example, creating a command or uploading a file), without their content.',
          'Errors: their type, message, and the place in the code where they happened, after removing tokens, addresses, logins, and the paths with your system user.',
        ],
      },
      {
        title: 'What is never sent',
        paragraphs: [
          'Your Twitch names or IDs, chat messages, the text of your commands, events, timers, and lists, your variables, tokens, the addresses you call, the overlay URL, your files, or your IP address (PostHog is set to discard it). The statistics are used only to improve RungeBot, are never sold or shared, and PostHog keeps them for a limited time.',
        ],
      },
      {
        title: 'Turning statistics off',
        paragraphs: [],
        items: [
          'In the panel, each account turns off the statistics of its channel in its settings.',
          'In the desktop app, Settings turns them off for the whole installation.',
          'On a server you run, the TELEMETRY=off variable turns them off for the whole server.',
        ],
      },
      {
        title: 'Who the app connects to',
        paragraphs: [],
        items: [
          'Twitch: to log in, read and send chat, receive channel events, and use the Twitch API.',
          'GitHub: at startup, to check for a newer version.',
          'PostHog, in the European Union: the anonymous statistics and errors described above, unless they are turned off.',
          'The addresses you put in your commands, events, and timers, and the AI server you set up, if any. They get what you configure, and their own policies apply.',
          'YouTube, only if you use song requests: see the next section.',
          'This site, rungebot.app: the list of the giveaway battles comes from here, and so do the pages that show the battles and the ready-made alerts. The battles open in the overlay on your computer, which gives them the names, the avatars, and the prize right there, and they send them to nobody. The avatars and the clips come from Twitch.',
          'OBS, on your own computer, to show the overlay.',
        ],
      },
      {
        title: 'Song requests and YouTube',
        paragraphs: [
          'Song requests are off until you turn them on. They use YouTube API Services: the overlay plays each song in YouTube\'s own player, RungeBot asks YouTube for the title of a link and sends it the name of a song to search for it (with your YouTube key, if you save one), and the panel asks its player for the videos of a playlist you import. YouTube never gets who asked for a song. Its player may use cookies and collects data as it does on any site.',
          'What YouTube does with that data is in the Google Privacy Policy: https://policies.google.com/privacy. You can delete your key in Music, and revoke it in your Google account.',
        ],
      },
      {
        title: 'Twitch data the app uses',
        paragraphs: [
          'The IDs and logins of the broadcaster and the bot; chat messages and who sent them, to run commands; the channel events you turn on (follows, subscriptions, cheers, raids, channel point redemptions, and the like); and the stream status. The app uses them only for what you set up, and stores them only when you ask it to (for example, adding a viewer to a list or doing a giveaway).',
        ],
      },
      {
        title: 'Deleting your data',
        paragraphs: [
          'Since everything is on your computer, you delete it yourself:',
        ],
        items: [
          'To delete everything, uninstall RungeBot and delete its data folder (%APPDATA%\\RungeBot). If you want to keep a copy, export your channel from the panel first.',
          'To revoke the app\'s access to your Twitch accounts, disconnect RungeBot in your Twitch settings, under Connections.',
        ],
      },
      {
        title: 'This website',
        paragraphs: [
          'This is a static site hosted on GitHub Pages, without cookies. It counts visits with Cloudflare Web Analytics, which uses no cookies and does not store IP addresses: it records the page, where the visit came from, the country, and the browser and system. As the host, GitHub may keep technical logs (such as IP addresses) under the GitHub Privacy Statement. Downloads come from GitHub Releases, which counts how many times each file is downloaded.',
        ],
      },
      {
        title: 'Donations',
        paragraphs: [
          'If you donate, PayPal or Mercado Pago process the payment under their own policies. The project receives only what they show about the transfer, and uses it for nothing else.',
        ],
      },
      {
        title: 'Age',
        paragraphs: [
          'RungeBot is made for Twitch streamers, and Twitch requires its users to be at least 13 years old (or older where local law says so).',
        ],
      },
      {
        title: 'Changes and contact',
        paragraphs: [
          'This page changes when the app changes what it stores or sends. The date at the top shows the last change, and the panel asks every account to accept the new version.',
          `Questions about this policy: ${ABOUT.contactEmail}.`,
        ],
      },
    ],
  },
  terms: {
    title: 'Terms of use',
    description: 'The terms under which RungeBot is offered.',
    updated: 'Last updated: December 26, 2026',
    intro: 'These terms cover the RungeBot app and this website. Each account accepts them, together with the privacy policy, the first time it opens the panel; by using RungeBot, you accept them.',
    sections: [
      {
        title: 'License',
        paragraphs: [
          'RungeBot is free. Its code and app are offered under the PolyForm Noncommercial License 1.0.0, which sets what you may do with them.',
        ],
      },
      {
        title: 'No warranty',
        paragraphs: [
          'RungeBot is provided "as is", without warranty of any kind. Its authors are not liable for any damage or loss that comes from using it, including lost data, interrupted streams, or actions taken by your bot.',
        ],
      },
      {
        title: 'Your responsibility',
        paragraphs: [
          'The bot acts with your Twitch accounts and does what you configure. You are responsible for:',
        ],
        items: [
          'The commands, events, timers, lists, overlays, and messages you set up, and what they send to other services.',
          'The AI server you connect and the answers it gives in your chat.',
          'The songs that play in your stream, and having permission to use them.',
          'Following the Twitch Terms of Service and Community Guidelines, and the laws that apply to you.',
          'Keeping your computer and the app\'s data folder safe.',
        ],
      },
      {
        title: 'Anonymous statistics',
        paragraphs: [
          'RungeBot sends anonymous usage statistics and error reports, as the privacy policy explains. You can turn them off at any time, and RungeBot works the same without them.',
        ],
      },
      {
        title: 'Other services',
        paragraphs: [
          'Twitch, GitHub, AI servers, and any address you call have their own terms, which apply when RungeBot uses them for you.',
          'If you use song requests, you also accept the YouTube Terms of Service: https://www.youtube.com/t/terms.',
        ],
      },
      {
        title: 'Donations',
        paragraphs: [
          'Donations are voluntary gifts to support the project. They do not buy features, support, priority, or any other right.',
        ],
      },
      {
        title: 'Twitch',
        paragraphs: [
          'RungeBot is not affiliated with, sponsored by, or endorsed by Twitch. Twitch is a trademark of Twitch Interactive, Inc.',
        ],
      },
      {
        title: 'Changes and contact',
        paragraphs: [
          'These terms may change. The date at the top shows the last change, and the panel asks you to accept the new version.',
          `Questions about these terms: ${ABOUT.contactEmail}.`,
        ],
      },
    ],
  },
};
