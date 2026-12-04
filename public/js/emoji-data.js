// Standard emoji for the picker, ":name" suggestions and reactions. Every line is "emoji name other words".
// Only widely supported emoji (no skin tones, no joined sequences), so they look right on every device.
// The first word after the emoji is its short name (":grinning").
const RAW = [
  ["smileys", "Smileys", "😀", `
😀 grinning happy
😃 smiley happy
😄 smile happy
😁 grin
😆 laughing
😅 sweat_smile nervous
🤣 rofl rolling laughing
😂 joy tears laughing lol
🙂 slight_smile
🙃 upside_down
😉 wink
😊 blush happy
😇 innocent angel
🥰 love adore hearts
😍 heart_eyes love
🤩 star_struck wow
😘 kiss blow_kiss
😋 yum tasty
😛 tongue
😜 wink_tongue silly
🤪 zany crazy
😎 cool sunglasses
🤓 nerd
🥳 party celebrate
😏 smirk
😒 unamused
😞 disappointed sad
😔 pensive
😢 cry sad tear
😭 sob crying
😤 huff triumph
😠 angry mad
😡 rage furious
🤬 swearing cursing
😱 scream shocked
😨 fearful scared
😰 anxious worried
🤔 thinking hmm
🤗 hug hugging
🤭 giggle oops
🤫 shush quiet secret
🙄 eye_roll
😬 grimace awkward
😴 sleeping zzz tired
🤤 drool
😪 sleepy
😵 dizzy
🤯 mind_blown exploding_head
🥶 cold freezing
🥵 hot sweating
🤢 nauseated sick
🤮 vomit
🤧 sneeze
😷 mask
🤒 fever sick
🥺 pleading puppy_eyes
😳 flushed embarrassed
😮 open_mouth wow
😲 astonished
😐 neutral
😑 expressionless
😶 no_mouth speechless
🤨 raised_eyebrow suspicious
🧐 monocle curious
😈 devil smiling_imp
👿 imp
💀 skull dead
☠️ skull_crossbones
👻 ghost
👽 alien
🤖 robot
💩 poop
🙈 see_no_evil monkey
🙉 hear_no_evil monkey
🙊 speak_no_evil monkey`],
  ["people", "People", "👍", `
👍 thumbsup like yes approve +1
👎 thumbsdown dislike no -1
👏 clap applause
🙌 raised_hands hooray
🤝 handshake deal
🙏 pray thanks please folded_hands
👋 wave hello bye
🤚 raised_back_hand
✋ raised_hand high_five stop
🖖 vulcan spock
👌 ok_hand perfect
✌️ victory peace
🤞 crossed_fingers luck
🤟 love_you
🤘 rock_on metal
👈 point_left
👉 point_right
👆 point_up
👇 point_down
☝️ index_up
💪 muscle strong flex
✍️ writing
🤳 selfie
👀 eyes look watching
👁️ eye
🧠 brain smart
👑 crown king queen
🦴 bone
👶 baby
🧒 child kid
👦 boy
👧 girl
🧑 person
👨 man
👩 woman
🧔 beard
👴 old_man
👵 old_woman
🤷 shrug
🤦 facepalm
🙋 raising_hand
🙇 bow sorry
🏃 running
💃 dancing dance
🕺 man_dancing
🧙 mage wizard
🧛 vampire
🧟 zombie
🦸 hero superhero`],
  ["nature", "Animals & nature", "🐧", `
🐶 dog puppy
🐱 cat kitten
🐭 mouse
🐹 hamster
🐰 rabbit bunny
🦊 fox
🐻 bear
🐼 panda
🐨 koala
🐯 tiger
🦁 lion
🐮 cow
🐷 pig
🐸 frog
🐵 monkey
🐔 chicken
🐧 penguin
🐦 bird
🐤 chick
🦆 duck
🦉 owl
🦇 bat
🐺 wolf
🐴 horse
🦄 unicorn
🐝 bee
🐛 bug caterpillar
🦋 butterfly
🐌 snail
🐞 ladybug
🐢 turtle
🐍 snake
🦎 lizard
🐙 octopus
🦑 squid
🐠 tropical_fish
🐟 fish
🐡 pufferfish
🐬 dolphin
🐳 whale
🦈 shark
🐊 crocodile
🐘 elephant
🦒 giraffe
🦓 zebra
🐉 dragon
🦖 trex dinosaur
🐾 paw_prints
🌵 cactus
🌲 evergreen_tree
🌳 tree
🌴 palm_tree
🌱 seedling
🌿 herb
🍀 four_leaf_clover luck
🍁 maple_leaf
🍂 fallen_leaf
🌹 rose
🌻 sunflower
🌷 tulip
🌸 blossom cherry
🍄 mushroom
🌍 earth globe
🌙 moon crescent
🌕 full_moon
☀️ sun
⭐ star
🌟 glowing_star
🌠 shooting_star
🌌 galaxy milky_way night
🪐 planet saturn
☁️ cloud
🌧️ rain
⛈️ thunderstorm
❄️ snowflake
⛄ snowman
🌈 rainbow
🌊 ocean_wave water
🌋 volcano
🔥 fire flame lit
💧 droplet water
⚡ zap lightning
☄️ comet`],
  ["food", "Food & drink", "🍕", `
🍎 apple
🍏 green_apple
🍐 pear
🍊 orange
🍋 lemon
🍌 banana
🍉 watermelon
🍇 grapes
🍓 strawberry
🍒 cherries
🍑 peach
🥭 mango
🍍 pineapple
🥥 coconut
🥝 kiwi
🍅 tomato
🥑 avocado
🥦 broccoli
🥕 carrot
🌽 corn
🥔 potato
🍞 bread
🥐 croissant
🧀 cheese
🥚 egg
🍳 cooking fried_egg
🥓 bacon
🍔 burger hamburger
🍟 fries
🍕 pizza
🌭 hotdog
🌮 taco
🍣 sushi
🍜 ramen noodles
🍝 spaghetti pasta
🍪 cookie
🍩 donut
🍰 cake
🎂 birthday_cake
🍫 chocolate
🍬 candy
🍭 lollipop
🍿 popcorn
🥛 milk
☕ coffee
🍵 tea
🧃 juice
🥤 soda cup
🍺 beer
🥂 cheers clinking_glasses
🍷 wine
🍾 champagne`],
  ["play", "Activities & Minecraft", "🎮", `
🎮 game controller gaming
🕹️ joystick
🎲 dice
🧩 puzzle
♟️ chess
🎯 dart bullseye target
⛏️ pickaxe mining minecraft
🪓 axe
🗡️ dagger sword
⚔️ crossed_swords battle pvp
🏹 bow_arrow archery
🛡️ shield
🧪 potion test_tube
💎 diamond gem
🪙 coin
🧱 brick block
🔨 hammer build
🏆 trophy winner
🥇 gold first medal
🥈 silver second medal
🥉 bronze third medal
🏅 medal
🎉 tada party_popper celebrate
🎊 confetti
🎈 balloon
🎁 gift present
🎃 pumpkin halloween
🎄 christmas_tree
🕎 menorah hanukkah
✡️ star_of_david
⚽ soccer football
🏀 basketball
🏈 american_football
⚾ baseball
🎾 tennis
🏐 volleyball
🏓 ping_pong
🥊 boxing
🎸 guitar
🎹 piano
🥁 drum
🎧 headphones
🎤 microphone sing
🎬 clapper movie
🎨 art palette
🎭 theater
🎵 music note
🎶 notes music`],
  ["places", "Travel & places", "🚀", `
🚀 rocket
🛸 ufo flying_saucer
✈️ airplane
🚗 car
🚕 taxi
🚌 bus
🚂 train
🚲 bike bicycle
⛵ sailboat
🚢 ship
🏠 house home
🏰 castle
🗼 tower
🏝️ island
🏔️ mountain
⛺ tent camping
🗺️ map world
🧭 compass
🌅 sunrise
🌆 city sunset
🌃 night_city
🎡 ferris_wheel
🎢 roller_coaster`],
  ["objects", "Objects", "💡", `
📱 phone mobile
💻 laptop computer
🖥️ desktop pc
⌨️ keyboard
🖱️ mouse_pc
📷 camera
📺 tv
📻 radio
💡 bulb idea light
🔋 battery
🔌 plug
💰 money_bag
💸 money_wings
💳 credit_card
📦 package box
📌 pushpin pin
📎 paperclip
✏️ pencil
📝 memo note write
📅 calendar
📊 chart graph stats
📣 megaphone
📢 loudspeaker announce
🔔 bell notification
🔕 bell_off mute
🔍 magnifier search
⏰ alarm_clock
⌛ hourglass
🛒 cart shopping
🧰 toolbox
🔧 wrench
⚙️ gear settings
🔗 link
🔒 lock
🔓 unlock
🔑 key
🏁 chequered_flag finish
🚩 flag red_flag
🏴 black_flag
📖 book
📚 books
💌 love_letter mail
✉️ envelope mail
🎟️ ticket
🪄 magic_wand
🔮 crystal_ball`],
  ["symbols", "Symbols", "❤️", `
❤️ heart red_heart love
🧡 orange_heart
💛 yellow_heart
💚 green_heart
💙 blue_heart
💜 purple_heart
🖤 black_heart
🤍 white_heart
🤎 brown_heart
💔 broken_heart
❣️ heart_exclamation
💕 two_hearts
💞 revolving_hearts
💓 heartbeat
💗 growing_heart
💖 sparkling_heart
💘 cupid
💝 heart_gift
✨ sparkles magic
💫 dizzy_star
💥 boom explosion
💢 anger
💯 hundred perfect
💬 speech_bubble chat
💭 thought_bubble
💤 zzz sleep
✅ check_mark_button yes done
☑️ ballot_check
✔️ check
❌ cross_mark no
❎ cross_button
❓ question
❗ exclamation
‼️ double_exclamation
⚠️ warning
🚫 prohibited no_entry
⛔ no_entry
🔞 no_under_18
➕ plus
➖ minus
✖️ multiply
♻️ recycle
🔄 refresh arrows
⬆️ up_arrow
⬇️ down_arrow
⬅️ left_arrow
➡️ right_arrow
🔴 red_circle
🟠 orange_circle
🟡 yellow_circle
🟢 green_circle
🔵 blue_circle
🟣 purple_circle
⚫ black_circle
⚪ white_circle
🔺 red_triangle
🆒 cool_button
🆕 new
🆗 ok
🔥 hot fire`],
];

export const EMOJI_GROUPS = RAW.map(([id, label, icon, text]) => ({
  id, label, icon,
  items: text.trim().split("\n").map((line) => {
    const [char, name, ...words] = line.trim().split(/\s+/);
    return { char, name, words: [name, ...words].map((w) => w.toLowerCase().replace(/_/g, " ")).join(" ") };
  }),
}));

// every standard emoji once (🔥 is in two groups)
const seen = new Set();
export const ALL_EMOJI = EMOJI_GROUPS.flatMap((g) => g.items).filter((e) => !seen.has(e.char) && seen.add(e.char));

// Find emoji by typed text: names starting with it first, then any word starting with it, then any part of it.
export function findEmoji(text, limit = 40) {
  const t = String(text || "").toLowerCase().replace(/_/g, " ").trim();
  if (!t) return [];
  const a = [], b = [], c = [];
  for (const e of ALL_EMOJI) {
    const n = e.name.replace(/_/g, " ");
    if (n.startsWith(t)) a.push(e);
    else if (e.words.split(" ").some((w) => w.startsWith(t))) b.push(e);
    else if (e.words.includes(t)) c.push(e);
  }
  return [...a, ...b, ...c].slice(0, limit);
}

