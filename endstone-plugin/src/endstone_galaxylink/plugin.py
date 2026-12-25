"""GalaxyLink for Endstone (Bedrock Dedicated Server).

Adds /link CODE (the code comes from the GalaxySMP website), voice chat icons,
ranks (/ranks) and the economy: money, /pay, /shop, /sell, /ah and shop NPCs.
"""

import json
import threading
import time
import urllib.error
import urllib.request

from endstone import ColorFormat, Player
from endstone.command import Command, CommandSender
from endstone.event import (PlayerLoginEvent, ActorDamageEvent, ActorDeathEvent, ActorExplodeEvent, ActorSpawnEvent, ActorTeleportEvent, BlockBreakEvent, BlockExplodeEvent,
                            BlockFromToEvent, BlockPlaceEvent, PlayerChatEvent, PlayerCommandEvent, PlayerDeathEvent,
                            PlayerDropItemEvent, PlayerItemConsumeEvent, PlayerInteractActorEvent, PlayerInteractEvent, PlayerJoinEvent, PlayerQuitEvent,
                            PlayerRespawnEvent, ActorKnockbackEvent, PlayerPickupItemEvent,
                            event_handler)
from endstone.plugin import Plugin
from endstone_galaxylink.safety import later
try:  # pistons (newer Endstone versions)
    from endstone.event import BlockPistonExtendEvent, BlockPistonRetractEvent
except ImportError:
    BlockPistonExtendEvent = BlockPistonRetractEvent = None

from endstone_galaxylink import settings
from endstone_galaxylink.auction import AuctionHouse
from endstone_galaxylink.chatfilter import ChatFilter
from endstone_galaxylink.announcements import Announcements
from endstone_galaxylink.moderation import Moderation
from endstone_galaxylink.blocklog import BlockLog, states_of
from endstone_galaxylink.progress import Progress
from endstone_galaxylink.leaderboards import Leaderboards
from endstone_galaxylink.floating import FloatingTexts
from endstone_galaxylink.jobs import Jobs
from endstone_galaxylink.shopchests import ShopChests
from endstone_galaxylink.servercontrol import ServerControl
from endstone_galaxylink.crates import Crates
from endstone_galaxylink.penguins import Penguins
from endstone_galaxylink.elevators import Elevators
from endstone_galaxylink.ranktags import RankTags
from endstone_galaxylink import ranks as ranks_module
from endstone_galaxylink.progress import HOSTILE, short as short_id
from endstone_galaxylink.economy import HUD_TICKS, Economy
from endstone_galaxylink.helpmenu import HelpMenu
from endstone_galaxylink.welcome import Welcome
from endstone_galaxylink.npc import HOLD_TICKS, NpcManager
from endstone_galaxylink.plans import CHECK_TICKS, Plans
from endstone_galaxylink.minigames import STAFF_PERMISSION, Minigames
from endstone_galaxylink.plots import Plots
from endstone_galaxylink.ranks import RankManager, name_text, tag_text, tag_spec
from endstone_galaxylink.shop import Shop
from endstone_galaxylink.teleport import Teleports
from endstone_galaxylink.voice import VoiceLink
from endstone_galaxylink.winter import Winter
from endstone_galaxylink.holidays import Holidays

VERSION = "2.195.0"


def _cmd(description, usage, perm, aliases=None):
    c = {"description": description, "usages": usage if isinstance(usage, list) else [usage], "permissions": [perm]}
    if aliases:
        c["aliases"] = aliases
    return c


def _perm(description, default):
    return {"description": description, "default": default}

COOLDOWN_SECONDS = 5
TIMEOUT_SECONDS = 15


class GalaxyLink(Plugin):
    api_version = "0.5"
    description = "GalaxySMP: account linking (/link), website voice chat and ranks (/ranks)."
    website = "https://galaxymc.us"

    commands = {
        "link": _cmd("Link your account to the GalaxySMP website.", "/link <code: message>", "galaxylink.command.link"),
        "ranks": _cmd("Manage GalaxySMP ranks.", "/ranks", "galaxylink.command.ranks"),
        "money": _cmd("See your money (or someone else's).", "/money [player: message]", "galaxylink.command.money",
                      ["bal", "balance"]),
        "pay": _cmd("Send money to a player, like /pay Steve 2.5k", "/pay <player: player> <amount: message>",
                    "galaxylink.command.pay"),
        "baltop": _cmd("The richest players.", "/baltop", "galaxylink.command.baltop"),
        "shop": _cmd("Buy and sell items.", "/shop", "galaxylink.command.shop"),
        "sell": _cmd("Sell items: /sell, /sell hand or /sell all", "/sell [what: message]", "galaxylink.command.sell"),
        "ah": _cmd("The Auction House. /ah sell <price> sells the item in your hand.", "/ah [action: message]",
                   "galaxylink.command.ah", ["auction"]),
        "setmoney": _cmd("Set a player's money.", "/setmoney <player: player> <amount: message>", "galaxylink.command.setmoney"),
        "addmoney": _cmd("Give a player money.", "/addmoney <player: player> <amount: message>", "galaxylink.command.addmoney"),
        "takemoney": _cmd("Take money from a player.", "/takemoney <player: player> <amount: message>",
                          "galaxylink.command.takemoney"),
        "shopnpc": _cmd("Staff: place a shop NPC here. /shopnpc fix puts back missing ones.", "/shopnpc [action: message]", "galaxylink.command.shopnpc"),
        "guide": _cmd("Help: server info, rules and commands. Command blocks: guide @p", "/guide [player: player]", "galaxylink.command.guide"),
        "party": _cmd("Invite players, accept an invite or leave. Chat: /p <message>.", "/party [action: message]", "galaxylink.command.party"),
        "call": _cmd("Voice call a friend: /call <player>, accept, decline, add, hangup.",
                     "/call [action: message]", "galaxylink.command.call"),
        "p": _cmd("Party chat.", "/p <message: message>", "galaxylink.command.party", ["pc"]),
        "sift": _cmd("Staff: go to the Sift (/sift build, stop, status).", "/sift [action: message]", "galaxylink.command.sift"),
        "border": _cmd("Staff: world borders, the Border Axe and teleports.", "/border [tp|list|axe|reset] [name: message]", "galaxylink.command.border"),
        "portal": _cmd("Picture portals: get the Portal Axe, list or remove portals.", "/portal [action: message]", "galaxylink.command.portal"),
        "menu": _cmd("The Main Menu: servers, how to play, rules, news and the Store.", "/menu", "galaxylink.command.menu", ["mainmenu", "hub"]),
        "pet": _cmd("Your pets: /pet, /pet all, /pet <name>, settle, follow, play.", "/pet [name: message]", "galaxylink.command.pet", ["pets", "bringpet"]),
        "tpa": _cmd("Ask to teleport to a player.", "/tpa <player: player>", "galaxylink.command.tpa"),
        "tpahere": _cmd("Ask a player to teleport to you.", "/tpahere <player: player>", "galaxylink.command.tpahere"),
        "tpaccept": _cmd("Accept a teleport request.", "/tpaccept [player: message]", "galaxylink.command.tpaccept", ["tpyes"]),
        "tpdeny": _cmd("Say no to a teleport request.", "/tpdeny [player: message]", "galaxylink.command.tpdeny", ["tpno"]),
        "spawn": _cmd("Go to spawn.", "/spawn", "galaxylink.command.spawn"),
        "setspawn": _cmd("Set spawn to where you stand.", "/setspawn", "galaxylink.command.setspawn"),
        "home": _cmd("Teleport to one of your homes.", "/home [name: message]", "galaxylink.command.home"),
        "sethome": _cmd("Save a home where you stand.", "/sethome [name: message]", "galaxylink.command.sethome"),
        "delhome": _cmd("Delete a home.", "/delhome <name: message>", "galaxylink.command.delhome"),
        "homes": _cmd("List your homes.", "/homes", "galaxylink.command.homes"),
        "back": _cmd("Go back to where you died or last teleported from.", "/back", "galaxylink.command.back"),
        "plan": _cmd("See your subscription plan.", "/plan", "galaxylink.command.plan"),
        "plot": _cmd("Manage your plot. /plot shovel gets the claiming shovel.", "/plot [action: message]", "galaxylink.command.plot", ["plots"]),
        "daily": _cmd("Claim your daily reward.", "/daily", "galaxylink.command.daily", ["reward"]),
        "car": _cmd("Your cars: bring one to you, put it away, lock it, give keys.", "/car [action: message]",
                    "galaxylink.command.car", ["cars", "garage", "vehicle"]),
        "dmv": _cmd("The DMV (near its desk): driver's license, buy a car, registration. Staff: /dmv license <player> suspend|restore|revoke.",
                    "/dmv [args: message]", "galaxylink.command.dmv"),
        "airport": _cmd("Book a flight at an airport. Staff: /airport add <CODE> <name> at the arrivals gate, remove, list, price, go.",
                        "/airport [args: message]", "galaxylink.command.airport", ["flights", "fly"]),
        "winter": _cmd("The winter event: daily gifts, the Snowball Fight and the Winter Shop.", "/winter [action: message]",
                       "galaxylink.command.winter", ["advent"]),
        "holiday": _cmd("Holiday events: daily gifts, the holiday game and the Holiday Shop.", "/holiday [action: message]",
                        "galaxylink.command.holiday", ["holidays"]),
        "fashion": _cmd("Seasonal Fashion: limited outfits sold in clothing stores; stock your own store.", "/fashion [season: message]",
                        "galaxylink.command.fashion", ["clothes", "clothing"]),
        "quests": _cmd("See today's quests.", "/quests", "galaxylink.command.quests", ["quest"]),
        "achievements": _cmd("See your achievements.", "/achievements", "galaxylink.command.achievements", ["ach"]),
        "stats": _cmd("See your stats, or another player's.", "/stats [player: message]", "galaxylink.command.stats"),
        "leaderboard": _cmd("Place or remove floating leaderboards (staff).", "/leaderboard", "galaxylink.command.leaderboard", ["lb"]),
        "cosmetics": _cmd("Pick a particle trail and join effects.", "/cosmetics", "galaxylink.command.cosmetics", ["trails"]),
        "jobs": _cmd("Pick a job and earn money while you play.", "/jobs", "galaxylink.command.jobs", ["job"]),
        "crates": _cmd("Crates: place them, edit prizes, give keys (staff).", "/crates", "galaxylink.command.crates"),
        "giant": _cmd("Grow to giant size, pick players up and eat them (owner, or a rank with the giant command).", "/giant [off|eye] [blocks: message]", "galaxylink.command.giant"),
        "legend": _cmd("Legendary gear: make it, give it to a player, take it back (owner only).", "/legend [sword|bow|mace|spear|armor|all|revoke] [player: message]", "galaxylink.command.legend"),
        "givekey": _cmd("Give crate keys (staff).", "/givekey <player: message>", "galaxylink.command.givekey"),
        "elevator": _cmd("Get the Elevator Tool back, or open it (Galaxy+, Pro+ and staff).", "/elevator", "galaxylink.command.elevator", ["elevators"]),
        "votecomputer": _cmd("Staff: Voting Computers and Player of the Month voting.", "/votecomputer", "galaxylink.command.votecomputer", ["potm"]),
        "ranktags": _cmd("Smooth gradient rank tags (pictures) on or off.", "/ranktags [state: message]", "galaxylink.command.ranktags"),
        "dm": _cmd("Send a direct message to a community member (website and game).", "/dm <player: message>", "galaxylink.command.dm", ["msgweb"]),
        "tc": _cmd("Talk to your team (teams are made on galaxymc.us).", "/tc [message: message]", "galaxylink.command.dm", ["teamchat"]),
        "restaurant": _cmd("Restaurants: order food, run your restaurant, the Food guide and Kitchen guide.", "/restaurant", "galaxylink.command.dm", ["restaurants", "food"]),
        "government": _cmd("The government: agencies and papers, laws and votes, petitions.", "/government", "galaxylink.command.dm", ["gov"]),
        "hotel": _cmd("Hotels: your room, and hotels with free rooms (players open it from Search).", "/hotel", "galaxylink.command.hotel", ["hotels"]),
        "farmers": _cmd("The Farmers Market: sell crops to restaurants and stores, or buy crops.", "/farmers", "galaxylink.command.dm", ["farmersmarket"]),
        "paper": _cmd("The Galaxy Gazette, the daily server newspaper: read today's paper or write an article.", "/paper", "galaxylink.command.dm", ["newspaper", "gazette"]),
        "town": _cmd("Your town: who's online, or talk in the town chat (towns are made on galaxymc.us).", "/town [message: message]", "galaxylink.command.dm", ["townchat"]),
        "events": _cmd("Player events: concerts, parties and shows. Get tickets (paid by card) and go to the venue.", "/events", "galaxylink.command.dm", ["tickets", "concerts"]),
        "league": _cmd("Your team's sports leagues: standings, next matches, report a score.", "/league", "galaxylink.command.dm", ["leagues"]),
        "club": _cmd("Your clubs: the hangout, who's online, or talk in the club chat.", "/club [message: message]", "galaxylink.command.dm", ["clubs", "cc"]),
        "skills": _cmd("Your skills (Mining, Farming, Cooking, Driving, Fishing) and their perks.", "/skills",
                       "galaxylink.command.skills", ["skill", "levels"]),
        "worldevent": _cmd("The world event happening now. Staff: /worldevent start <kind>, stop, list.", "/worldevent [args: message]",
                           "galaxylink.command.worldevent", ["worldevents"]),
        "merchant": _cmd("The Traveling Merchant (only while it's in town).", "/merchant", "galaxylink.command.merchant"),
        "bounty": _cmd("Bounties: ask players to bring you items for a reward, or fill someone's bounty.", "/bounty",
                       "galaxylink.command.bounty", ["bounties"]),
        "fishing": _cmd("The fishing tournament: standings, or when the next one starts.", "/fishing", "galaxylink.command.dm", ["fish"]),
        "r": _cmd("Reply to your last direct message.", "/r <message: message>", "galaxylink.command.dm", ["reply"]),
        "report": _cmd("Report a player who is breaking the rules.", "/report [player: message]", "galaxylink.command.report"),
        "shift": _cmd("Staff shifts: /shift on, break, back, off or status.", "/shift [action: message]", "galaxylink.command.shift"),
        "whois": _cmd("See a player's profile: rank, company, badges, bio, playtime and more (online or not).", "/whois [player: message]", "galaxylink.command.whois", ["profile"]),
        "warp": _cmd("Visit a player's warp (Galaxy Pro+ members make them).", "/warp [name: message]", "galaxylink.command.warp"),
        "setwarp": _cmd("Galaxy Pro+: set your public warp where you stand.", "/setwarp <name: message>", "galaxylink.command.setwarp"),
        "delwarp": _cmd("Delete your warp (staff: any warp).", "/delwarp [name: message]", "galaxylink.command.delwarp"),
        "goal": _cmd("See the server-wide goal and how close everyone is.", "/goal", "galaxylink.command.goal"),
        "mod": _cmd("Staff moderation panel: warn, mute, kick, ban, reports and block logs.", "/mod", "galaxylink.command.mod"),
        "modban": _cmd("Ban a player (staff).", "/modban <player: message>", "galaxylink.command.modban"),
        "inspect": _cmd("Turn the block inspector on or off: see who placed or broke blocks.", "/inspect", "galaxylink.command.inspect"),
        "rollback": _cmd("Undo a player's block changes (griefing).", "/rollback [player: message]", "galaxylink.command.rollback"),
        "announcement": _cmd("Open the announcement panel, or announce a message to everyone.", "/announcement [message: message]", "galaxylink.command.announce", ["ann"]),
        "chatfilter": _cmd("Turn the chat filter on or off for everyone.", "/chatfilter [state: message]", "galaxylink.command.chatfilter"),
        "minigames": _cmd("The Minigame Center: host, join or watch minigames.", "/minigames", "galaxylink.command.minigames", ["minigame", "mg"]),
        "bedwars": _cmd("Play Bedwars.", "/bedwars [action: message]", "galaxylink.command.bedwars", ["bw"]),
        "leave": _cmd("Leave Bedwars, PvP, a Build Contest, the Giant Hunt, Spleef or a race.", "/leave", "galaxylink.command.bedwars"),
        "pvp": _cmd("PvP: free-for-all, duels, ranked, party fights and events.", "/pvp [action: message]", "galaxylink.command.pvp"),
        "raid": _cmd("Join a boss raid. Staff: /raid setspot, start, stop.", "/raid [action: message]", "galaxylink.command.raid"),
        "dungeon": _cmd("Co-op dungeons with your party. /dungeon leave to go back.", "/dungeon [action: message]", "galaxylink.command.dungeon", ["dungeons"]),
        "duel": _cmd("Duel a player: /duel <player> [kit], /duel accept, /duel deny.", "/duel [action: message]", "galaxylink.command.pvp"),
        "trade": _cmd("See trade offers to you (offer items at galaxymc.us/trades).", "/trade", "galaxylink.command.trade"),
        "business": _cmd("Your businesses: start one, hire a team, pay wages, trade shares.", "/business", "galaxylink.command.business", ["biz", "company"]),
        "bank": _cmd("The bank: your accounts, cards, loans, company accounts and contracts.", "/bank", "galaxylink.command.bank", ["atm"]),
        "police": _cmd("Police: your fines, report a crime, the Wanted Board, jail. Officers: fine, arrest. Staff: /police setup.",
                       "/police [setup: message]", "galaxylink.command.police", ["fines", "cop"]),
        "court": _cmd("The court: file a case, contest a fine, your cases and rulings. Judges: the docket.", "/court", "galaxylink.command.police", ["courts", "judge"]),
        "school": _cmd("The school: short courses that unlock jobs (Police, Judge, Pilot, driving). Staff: /school grant|revoke <player> <course>.",
                       "/school [args: message]", "galaxylink.command.school", ["licenses", "academy"]),
        "phone": _cmd("Your phone: Community, Biz, Bank, GPS, Delivery, Camera and Notes (or buy one).", "/phone", "galaxylink.command.phone", ["cellphone"]),
        "gps": _cmd("GPS on your phone: shows the way to an address or place. /gps 123 Galaxy Ave, /gps stop.", "/gps [place: message]", "galaxylink.command.phone", ["directions"]),
        "street": _cmd("Admins: build roads and get street signs.", "/street", "galaxylink.command.street", ["streets", "streetsign"]),
        "editor": _cmd("Admins: fill, replace, copy and move blocks, and build roads, with undo.", "/editor [undo: message]", "galaxylink.command.editor", ["edit"]),
        "afk": _cmd("Mark yourself as away (AFK), or back.", "/afk", "galaxylink.command.afk"),
        "tpd": _cmd("Teleport where staff sent you (like an accepted minigame).", "/tpd", "galaxylink.command.tpd"),
        "plotaxe": _cmd("Get the Plot Axe to make plots and protected areas.", "/plotaxe", "galaxylink.command.plotaxe"),
        "rtp": _cmd("Random teleport: go to a random spot in the wild. Command blocks: rtp @p", "/rtp [player: player]", "galaxylink.command.rtp", ["wild"]),
        "support": _cmd("Ask staff for help: your message goes to the staff team.", "/support [message: message]", "galaxylink.command.support", ["helpme"]),
        "parkour": _cmd("Parkour courses and records. /parkour back, /parkour leave.", "/parkour [action: message]", "galaxylink.command.parkour", ["pk"]),
        "map": _cmd("Get the server map item (the same map as galaxymc.us/map).", "/map [zoom: message]", "galaxylink.command.map"),
        "plate": _cmd("Make the pressure plate you stand on run a command.", "/plate [command: message]", "galaxylink.command.plate"),
    }
    permissions = {
        "galaxylink.command.link": _perm("Allows players to use /link.", True),
        "galaxylink.command.ranks": _perm("Allows managing ranks with /ranks (server operators).", "op"),
        "galaxylink.command.money": _perm("Allows /money.", True),
        "galaxylink.command.pay": _perm("Allows /pay.", True),
        "galaxylink.command.baltop": _perm("Allows /baltop.", "op"),  # 2.174: opens from Search instead (fewer commands)
        "galaxylink.command.shop": _perm("Allows /shop.", True),
        "galaxylink.command.sell": _perm("Allows /sell.", True),
        "galaxylink.command.ah": _perm("Allows the Auction House.", True),
        "galaxylink.command.setmoney": _perm("Allows /setmoney (server operators).", "op"),
        "galaxylink.command.addmoney": _perm("Allows /addmoney (server operators).", "op"),
        "galaxylink.command.takemoney": _perm("Allows /takemoney (server operators).", "op"),
        "galaxylink.command.shopnpc": _perm("Allows /shopnpc and editing NPCs (server operators).", "op"),
        "galaxylink.command.guide": _perm("Allows /guide.", True),
        "galaxylink.command.menu": _perm("Allows /menu.", True),
        "galaxylink.command.border": _perm("Allows /border (server operators).", "op"),
        "galaxylink.command.sift": _perm("Allows /sift (server operators).", "op"),
        "galaxylink.command.portal": _perm("Allows /portal (server operators).", "op"),
        "galaxylink.command.party": _perm("Allows /party and /p.", True),
        "galaxylink.command.call": _perm("Allows /call (voice calls with friends).", True),
        "galaxylink.command.pet": _perm("Allows /pet (bring your named pets to you).", True),
        "galaxylink.command.tpa": _perm("Allows /tpa.", True),
        "galaxylink.command.tpahere": _perm("Allows /tpahere.", True),
        "galaxylink.command.tpaccept": _perm("Allows /tpaccept.", True),
        "galaxylink.command.tpdeny": _perm("Allows /tpdeny.", True),
        "galaxylink.command.spawn": _perm("Allows /spawn.", True),
        "galaxylink.command.setspawn": _perm("Allows /setspawn (server operators).", "op"),
        "galaxylink.command.home": _perm("Allows /home.", True),
        "galaxylink.command.sethome": _perm("Allows /sethome.", True),
        "galaxylink.command.delhome": _perm("Allows /delhome.", "op"),  # 2.174: opens from Search instead (fewer commands)
        "galaxylink.command.homes": _perm("Allows /homes.", "op"),  # 2.174: opens from Search instead (fewer commands)
        "galaxylink.command.back": _perm("Allows /back.", True),
        "galaxylink.command.plan": _perm("Allows /plan.", "op"),  # 2.174: opens from Search instead (fewer commands)
        "galaxylink.command.plot": _perm("Allows /plot.", True),
        "galaxylink.command.plotaxe": _perm("Allows /plotaxe (server operators).", "op"),
        "galaxylink.command.rtp": _perm("Allows /rtp (random teleport into the wild).", True),
        "galaxylink.command.support": _perm("Allows /support (ask staff for help).", True),
        "galaxylink.command.parkour": _perm("Allows /parkour (setting up courses needs operator).", True),
        "galaxylink.command.map": _perm("Allows /map (the server map item).", True),
        "galaxylink.command.plate": _perm("Allows /plate: command pressure plates (server operators).", "op"),
        "galaxylink.command.minigames": _perm("Allows /minigames.", True),
        "galaxylink.command.bedwars": _perm("Allows /bedwars and /leave.", True),
        "galaxylink.command.pvp": _perm("Allows /pvp and /duel (building the arenas needs operator).", True),
        "galaxylink.command.dungeon": _perm("Allows /dungeon (status, stop and clear need operator).", True),
        "galaxylink.command.raid": _perm("Allows /raid (setting up the raid spot and starting raids needs operator).", True),
        "galaxylink.command.trade": _perm("Allows /trade.", True),
        "galaxylink.command.business": _perm("Allows /business (Galaxy Business in game).", True),
        "galaxylink.command.police": _perm("Allows /police and /court.", True),
        "galaxylink.command.skills": _perm("Allows /skills.", "op"),  # 2.174: opens from Search instead (fewer commands)
        "galaxylink.command.worldevent": _perm("Allows /worldevent (starting and stopping events is for operators).", True),
        "galaxylink.command.merchant": _perm("Allows /merchant.", True),
        "galaxylink.command.bounty": _perm("Allows /bounty.", True),
        "galaxylink.command.school": _perm("Allows /school (changing licenses is for operators).", True),
        "galaxylink.command.bank": _perm("Allows /bank (the bank in game).", True),
        "galaxylink.command.street": _perm("Allows /street (server operators).", "op"),
        "galaxylink.command.editor": _perm("Allows /editor: changing many blocks at once (server operators).", "op"),
        "galaxylink.command.phone": _perm("Allows /phone (the phone and its apps).", True),
        "galaxylink.command.report": _perm("Allows /report.", True),
        "galaxylink.command.shift": _perm("Allows /shift (the website decides who is staff).", True),
        "galaxylink.command.whois": _perm("Allows /whois.", True),
        "galaxylink.command.warp": _perm("Allows /warp.", True),
        "galaxylink.command.setwarp": _perm("Allows /setwarp (Galaxy Pro+ only).", True),
        "galaxylink.command.delwarp": _perm("Allows /delwarp (your own warp; staff: any).", True),
        "galaxylink.command.hotel": _perm("Allows /hotel.", "op"),  # opens from Search instead (fewer commands)
        "galaxylink.command.goal": _perm("Allows /goal.", "op"),  # 2.174: opens from Search instead (fewer commands)
        "galaxylink.command.dm": _perm("Allows /dm and /r.", True),
        "galaxylink.command.ranktags": _perm("Allows /ranktags (operators).", "op"),
        "galaxylink.command.elevator": _perm("Allows /elevator (plans decide who can build).", True),
        "galaxylink.command.votecomputer": _perm("Allows /votecomputer (staff only: checked when used).", True),
        "galaxylink.command.jobs": _perm("Allows /jobs.", True),
        "galaxylink.command.cosmetics": _perm("Allows /cosmetics.", "op"),  # 2.174: opens from Search instead (fewer commands)
        "galaxylink.command.crates": _perm("Allows /crates (operators, or give it with a rank).", "op"),
        "galaxylink.command.giant": _perm("Allows /giant (nobody by default: the owner, or give it with a rank).", False),
        "galaxylink.command.legend": _perm("Allows /legend (the command only works for the owner).", "op"),
        "galaxylink.command.givekey": _perm("Allows /givekey (operators, or give it with a rank).", "op"),
        "galaxylink.command.leaderboard": _perm("Allows /leaderboard (operators, or give it with a rank).", "op"),
        "galaxylink.command.daily": _perm("Allows /daily.", True),
        "galaxylink.command.car": _perm("Allows /car (your cars).", True),
        "galaxylink.command.dmv": _perm("Allows /dmv near a DMV desk (changing licenses is for operators).", True),
        "galaxylink.command.airport": _perm("Allows /airport at an airport (setting airports up is for operators).", True),
        "galaxylink.command.winter": _perm("Allows /winter (turning the event on or off is for operators).", True),
        "galaxylink.command.holiday": _perm("Allows /holiday (starting or stopping a holiday is for operators).", True),
        "galaxylink.command.fashion": _perm("Allows /fashion (changing the season is for operators).", True),
        "galaxylink.command.quests": _perm("Allows /quests.", "op"),  # 2.174: opens from Search instead (fewer commands)
        "galaxylink.command.achievements": _perm("Allows /achievements.", "op"),  # 2.174: opens from Search instead (fewer commands)
        "galaxylink.command.stats": _perm("Allows /stats.", "op"),  # 2.174: opens from Search instead (fewer commands)
        "galaxylink.command.mod": _perm("Allows /mod: warn, mute, kick, reports (operators, or give it with a rank).", "op"),
        "galaxylink.command.modban": _perm("Allows banning and unbanning in /mod (operators, or give it with a rank).", "op"),
        "galaxylink.command.inspect": _perm("Allows /inspect (operators, or give it with a rank).", "op"),
        "galaxylink.command.rollback": _perm("Allows /rollback (operators, or give it with a rank).", "op"),
        "galaxylink.command.announce": _perm("Allows /announce (server operators, or give it with a rank).", "op"),
        "galaxylink.command.chatfilter": _perm("Allows /chatfilter (server operators, or give it with a rank).", "op"),
        "galaxylink.command.tpd": _perm("Allows /tpd.", True),
        "galaxylink.command.afk": _perm("Allows /afk.", True),
        STAFF_PERMISSION: _perm("Minigame Staff: accept or decline minigame host requests. Give it with a rank.", "op"),
    }

    def on_load(self) -> None:
        # a world restore from the website is put in place here, before Minecraft opens the world
        try:
            from endstone_galaxylink.backup import apply_pending_restore
            apply_pending_restore(self.logger)
        except Exception as e:
            self.logger.error(f"[Backups] Restore check failed: {e}")
        from endstone_galaxylink.logosigns import prepare
        prepare(self.logger)  # Logo Signs load their frames from a file that must be there before the world opens

    def on_enable(self) -> None:
        self._last_use = {}
        self._voice = None
        from endstone_galaxylink.crashwatch import CrashWatch
        self.crashwatch = CrashWatch(self)  # tells the staff when the server didn't stop properly (and why, if it can)
        from endstone_galaxylink.diagnostics import Diagnostics
        self.diagnostics = Diagnostics(self)  # console, errors and health readings to the website, for troubleshooting
        self.economy = Economy(self)  # first: ranks read their saved copy from it
        self.ranks = RankManager(self)
        self.plans = Plans(self)
        self.shop = Shop(self)
        self.auction = AuctionHouse(self)
        from endstone_galaxylink.market import Market
        self.market = Market(self)  # Marketplace: sell from the website, buy orders
        from endstone_galaxylink.trades import Trades
        self.trades = Trades(self)
        from endstone_galaxylink.business import Business
        self.business = Business(self)
        from endstone_galaxylink.gov import Government
        self.gov = Government(self)  # /government: agencies, laws, petitions, papers (website: routes/government.js)
        from endstone_galaxylink.govrecords import Records
        self.govrecords = Records(self)  # licenses, cars and fines for the Government app
        from endstone_galaxylink.industry import Industry
        self.industry = Industry(self)  # /business > Goods, Licenses, Locations; Find a job (website: routes/industry.js)
        from endstone_galaxylink.construction import Construction
        self.construction = Construction(self)  # /business > Build jobs, and the hired crew's access to the plot (website: routes/construction.js)
        from endstone_galaxylink.bank import Bank
        self.bank = Bank(self)        # Galaxy Bank: /bank, Galaxy Card payments, company sales into company accounts
        from endstone_galaxylink.police import Police
        self.police = Police(self)    # police (fines, jail) and courts (cases, judges), and their furniture
        from endstone_galaxylink.school import School
        self.school = School(self)    # courses that unlock jobs: Police, Judge, Pilot, the DMV's driver's license
        self.npcs = NpcManager(self)
        self.help = HelpMenu(self)
        self.teleports = Teleports(self)
        self.plots = Plots(self)
        from endstone_galaxylink.plates import Plates
        self.plates = Plates(self)  # pressure plates that run a command (/plate guide)
        from endstone_galaxylink.support import Support
        self.support = Support(self)  # /support: ask staff for help (posts in #Staff Chat)
        from endstone_galaxylink.mapitem import GalaxyMap
        self.galaxymap = GalaxyMap(self)  # /map: the server map as a map item
        from endstone_galaxylink.plotplus import PlotPlus
        self.plotplus = PlotPlus(self)  # sell, rent and upgrade plots
        from endstone_galaxylink.mortgages import Mortgages
        self.mortgages = Mortgages(self)  # buy a plot with a bank mortgage; mortgaged plots stay locked; defaults are taken back
        from endstone_galaxylink.visits import Visits
        self.visits = Visits(self)  # Visit buttons on galaxymc.us/map, teleport requests from the Friends list
        from endstone_galaxylink.collection import Collection
        self.collection = Collection(self)  # item collection book (profiles on the website)
        from endstone_galaxylink.parkour import Parkour
        self.parkour = Parkour(self)  # parkour courses with best times
        self.minigames = Minigames(self)
        self._remove_old_friendbot()  # the friend bot was removed (BisectHosting's own Xbox Broadcast is used instead)
        from endstone_galaxylink.teams import Teams
        self.teams = Teams(self)  # teams from the website: gray [TAG] in chat, /tc, shared plots
        from endstone_galaxylink.towns import Towns
        self.towns = Towns(self)  # player towns from the website: /town, the town chat, plots shared with a town
        from endstone_galaxylink.newspaper import Newspaper
        self.newspaper = Newspaper(self)  # The Galaxy Gazette: /paper (the daily newspaper from the website)
        from endstone_galaxylink.playerevents import PlayerEvents
        self.playerevents = PlayerEvents(self)  # player events with tickets paid by card: /events
        from endstone_galaxylink.leagues import Leagues
        self.leagues = Leagues(self)  # team sports leagues: /league
        from endstone_galaxylink.clubs import Clubs
        self.clubs = Clubs(self)  # clubs: /club (hangout, chat)
        from endstone_galaxylink.fishing import Fishing
        self.fishing = Fishing(self)  # fishing tournaments (scheduled on the website)
        from endstone_galaxylink.buildcontest import BuildContest
        self.buildcontest = BuildContest(self)  # the Build Contest minigame (hosted through the Minigame Center)
        self.buildcontest.recover()
        from endstone_galaxylink.arcade import Arcade
        self.arcade = Arcade(self)  # Spleef, Boat Races and Elytra Races (Minigame Center)
        self.server.scheduler.run_task(self, self._safe("arcade.recover", self.arcade.recover), delay=200)
        self.chatfilter = ChatFilter(self)
        self.announcements = Announcements(self)
        self.moderation = Moderation(self)
        self.blocklog = BlockLog(self)
        self.progress = Progress(self)
        self.server.scheduler.run_task(self, self._safe("progress.tick", self.progress.tick), delay=1200, period=1200)
        self.leaderboards = Leaderboards(self)
        self.floating = FloatingTexts(self)
        self.jobs = Jobs(self)
        from endstone_galaxylink.skills import Skills
        self.skills = Skills(self)    # Mining, Farming, Cooking, Driving, Fishing levels with small perks, and the rest bonus
        self.server.scheduler.run_task(self, self._safe("skills.tick", self.skills.tick), delay=200, period=40)
        from endstone_galaxylink.worldevents import WorldEvents
        self.worldevents = WorldEvents(self)   # Traveling Merchant, market boom/crash, fishing frenzy, gold rush, double XP
        self.server.scheduler.run_task(self, self._safe("worldevents.tick", self.worldevents.tick), delay=1200, period=1200)
        from endstone_galaxylink.bounties import Bounties
        self.bounties = Bounties(self)   # /bounty: players pay for items other players bring (rewards held, items sent by post)
        self.server.scheduler.run_task(self, self._safe("bounties.tick", self.bounties.tick), delay=1300, period=6000)
        self.shopchests = ShopChests(self)
        self.servercontrol = ServerControl(self)  # maintenance mode, scheduled restart, welcome kit (website)
        from endstone_galaxylink.legend import Legend
        self.legend = Legend(self)  # owner-only legendary gear (George the Sword, Bow of Beluga...)
        from endstone_galaxylink.giant import Giant
        self.giant = Giant(self)  # /giant: giant size, pick players up and eat them
        from endstone_galaxylink.backup import Backups
        self.backups = Backups(self)  # nightly world backups (server + website)
        self.crates = Crates(self)
        self.penguins = Penguins(self)  # penguins (tamed with fish, Penguin's Grace) and potato chips
        self.welcome = Welcome(self)  # full-screen welcome screen on every join
        from endstone_galaxylink.pets import Pets
        self.pets = Pets(self)  # pet names, babies, Blub shoulder rides, Dumpling bounces
        from endstone_galaxylink.sift import Sift
        self.sift = Sift(self)  # the Sift: a sky island far away, its mobs and fireflies
        from endstone_galaxylink.portals import Portals
        self.portals = Portals(self)  # picture portals made with the Portal Axe
        from endstone_galaxylink.borders import Borders
        self.borders = Borders(self)  # a border for every server; only the owner can go outside
        from endstone_galaxylink.social import Social
        self.social = Social(self)  # Main Menu > Social: friends, parties, recent players, profile card
        from endstone_galaxylink.calls import Calls
        self.calls = Calls(self)  # /call: private voice calls with friends (the call runs on galaxymc.us/voice)
        from endstone_galaxylink.mail import Mail
        self.mail = Mail(self)  # Main Menu > Mail: website messages and notifications
        self.elevators = Elevators(self)
        from endstone_galaxylink.glassdoor import GlassDoors
        self.glassdoors = GlassDoors(self)
        from endstone_galaxylink.groceries import PizzaTrays
        self.pizzatrays = PizzaTrays(self)  # the Pizza Tray: add slices, take them one at a time
        from endstone_galaxylink.furniture import Furniture
        self.furniture = Furniture(self)  # Home Furniture: sofas, beds, fridges, ovens, sinks, the TV
        from endstone_galaxylink.registers import Registers
        self.registers = Registers(self)
        from endstone_galaxylink.baskets import Baskets
        self.baskets = Baskets(self)  # store shopping baskets and Anti-Theft Alarms
        from endstone_galaxylink.logosigns import LogoSigns
        self.logosigns = LogoSigns(self)  # Logo Signs, Banners and Hanging Signs: a logo or picture on a wall
        from endstone_galaxylink.postoffice import PostOffice
        self.postoffice = PostOffice(self)  # Mailboxes: letters and parcels to any player, even offline
        from endstone_galaxylink.finder import Finder
        self.finder = Finder(self)  # Search in the Main Menu, the phone and /guide: finds any feature without a command
        from endstone_galaxylink.phone import Phone
        self.phone = Phone(self)  # the Phone item: Community, Biz, Bank, GPS, Delivery, Camera and Notes
        from endstone_galaxylink.streets import Streets
        self.streets = Streets(self)  # street signs, streets and addresses
        from endstone_galaxylink.roads import Roads
        from endstone_galaxylink.traffic import Traffic
        self.traffic = Traffic(self)  # traffic lights, stop signs, speed limits, street lights
        self.roads = Roads(self)  # the Road Builder (/street, operators)
        from endstone_galaxylink.editor import Editor
        self.editor = Editor(self)  # the Editor (/editor, operators): change many blocks at once, with undo
        from endstone_galaxylink.gps import Gps
        self.gps = Gps(self)  # /gps: the way to an address or place
        from endstone_galaxylink.potm import PlayerOfTheMonth
        from endstone_galaxylink.newplayer import NewPlayer
        self.newplayer = NewPlayer(self)  # First Steps: the guided start (ID, job, bank, home)
        self.potm = PlayerOfTheMonth(self)  # Player of the Month: Voting Computers
        from endstone_galaxylink.dms import DirectMessages
        self.dms = DirectMessages(self)
        from endstone_galaxylink.cosmetics import Cosmetics, TRAIL_TICKS
        self.cosmetics = Cosmetics(self)
        self.ranktags = RankTags(self)
        from endstone_galaxylink.rewards import Rewards
        from endstone_galaxylink.afk import Afk
        self.afk = Afk(self)  # away after 3 minutes without moving, or /afk
        from endstone_galaxylink.packs import Packs
        self.packs = Packs(self)  # item packs (rewards and Store)
        self.rewards = Rewards(self)  # money and keys from the website (referrals, season pass, server goals)
        from endstone_galaxylink.gamechat import GameChat
        self.gamechat = GameChat(self)  # #Chat on the website <-> game chat
        from endstone_galaxylink.jobboard import JobBoard
        self.jobboard = JobBoard(self)  # #Jobs on the website: holds the reward when a job is posted
        from endstone_galaxylink.shifts import Shifts
        self.shifts = Shifts(self)    # /shift for staff
        from endstone_galaxylink.cards import PlayerCards
        self.cards = PlayerCards(self)  # /whois and sneak + tap a player
        from endstone_galaxylink.warps import Warps
        self.warps = Warps(self)      # Galaxy Pro+ public warps
        from endstone_galaxylink.goals import Goals
        self.goals = Goals(self)      # server-wide goals from the website
        from endstone_galaxylink.bedwars import Bedwars
        self.bedwars = Bedwars(self)
        from endstone_galaxylink.pvp import PvP
        self.winter = Winter(self)    # the winter event: daily gifts, Snowball Fight, Winter Shop
        self.holidays = Holidays(self)  # holiday events all year: gifts, a holiday game, the Holiday Shop
        from endstone_galaxylink.fashion import Fashion
        self.fashion = Fashion(self)  # seasonal fashion: limited outfits sold in clothing stores
        from endstone_galaxylink.uniforms import Uniforms
        self.uniforms = Uniforms(self)  # work uniforms that go on with a shift (police, firefighters, chefs, cashiers)
        from endstone_galaxylink.cars import Cars
        self.cars = Cars(self)        # cars and the DMV (licenses, buying, keys, crashes, insurance, fuel)
        from endstone_galaxylink.firedept import FireDept
        self.fire = FireDept(self)  # small safe building fires, firefighter shifts, the Fire Truck
        from endstone_galaxylink.fuel import Fuel
        self.fuel = Fuel(self)        # gas stations (Fuel Pumps players own)
        from endstone_galaxylink.tuning import Tuning
        self.tuning = Tuning(self)    # tuning shops (Tuning Stations players own: engine, paint, horn)
        from endstone_galaxylink.freight import Freight
        self.freight = Freight(self)  # Loading Docks, cargo in trucks and freight jobs between businesses
        from endstone_galaxylink.parking import Parking
        self.parking = Parking(self)  # meters, garages, No Parking signs, parking tickets, towing and the impound
        from endstone_galaxylink.moving import Moving
        self.moving = Moving(self)    # Moving day: furniture into boxes, into a truck, unpacked at the new home
        from endstone_galaxylink.dealer import Dealers
        self.dealers = Dealers(self)  # car dealerships: a lot of new and used cars, test drives
        self.dealers.cleanup()
        from endstone_galaxylink.airport import Airports
        self.airports = Airports(self)  # airports staff set up: flights across the map
        from endstone_galaxylink.restaurants import Restaurants
        self.restaurants = Restaurants(self)   # restaurants, dishes that fill hunger, the Farmers Market
        from endstone_galaxylink.hotels import Hotels
        self.hotels = Hotels(self)    # hotels: rooms by the night, key cards, a front desk, room service
        self.server.scheduler.run_task(self, self._safe("hotels.tick", self.hotels.tick), delay=300, period=100)
        self.pvp = PvP(self)          # GalaxySMP PvP: space arenas over the End's void
        from endstone_galaxylink.raids import Raids
        self.raids = Raids(self)       # boss raids (scheduled on the website, or /raid start)
        from endstone_galaxylink.dungeons import Dungeons
        self.dungeons = Dungeons(self)  # co-op dungeons (private, built in the End's void)
        for game in (self.bedwars, self.arcade, self.buildcontest):   # their saved hotbar comes back without the phone's lock
            game.restore_player = self._phone_after(game.restore_player)
        from endstone_galaxylink.livemap import LiveMap
        self.livemap = LiveMap(self)
        ranks_module.PICTURES = self.ranktags
        try:
            from endstone_galaxylink.ranktags import pack_report, clean_world_packs
            clean_world_packs(self.logger)
            for line in pack_report():
                self.logger.info("Packs: " + line)
            self.logger.info(self.ranktags.status())
        except Exception as e:
            self.logger.warning(f"Couldn't check the world's packs: {e}")
        self.server.scheduler.run_task(self, self.ranks.refresh_pictures, delay=40)  # plan tags, even before ranks arrive
        self.server.scheduler.run_task(self, self._safe("elevators.tick", self.elevators.tick), delay=2, period=2)
        self.server.scheduler.run_task(self, self._safe("baskets.tick", self.baskets.tick), delay=40, period=10)
        self.server.scheduler.run_task(self, self._safe("penguins.tick", self.penguins.tick), delay=40, period=10)
        self.server.scheduler.run_task(self, self._safe("pets.tick", self.pets.tick), delay=40, period=3)
        self.server.scheduler.run_task(self, self._safe("portals.tick", self.portals.tick), delay=40, period=4)
        self.server.scheduler.run_task(self, self._safe("borders.tick", self.borders.tick), delay=60, period=5)
        self.server.scheduler.run_task(self, self._safe("sift.build_tick", self.sift.build_tick), delay=20, period=1)
        self.server.scheduler.run_task(self, self._safe("sift.tick", self.sift.tick), delay=200, period=100)
        self.server.scheduler.run_task(self, self._safe("sift.piles", self.sift.piles.fast_tick), delay=220, period=10)  # Blub piles get bumped
        # The Sift is never built automatically at start any more (building far-away land is the heaviest job there
        # is, and doing it at every start made the server unstable). Staff run /sift build when the server is quiet.
        self.server.scheduler.run_task(self, self._watched("checking AFK players", self.afk.tick), delay=100, period=100)
        self.server.scheduler.run_task(self, self._safe("plates.tick", self.plates.tick), delay=40, period=4)
        self.server.scheduler.run_task(self, self._watched("setting up the map item", self.galaxymap.setup), delay=200)
        self.server.scheduler.run_task(self, self._watched("drawing printed photos", self.phone.setup), delay=220)
        self.server.scheduler.run_task(self, self._watched("drawing logo signs", self.logosigns.setup), delay=230)
        self.server.scheduler.run_task(self, self._safe("logosigns.tick", self.logosigns.tick), delay=260, period=10)
        self.server.scheduler.run_task(self, self._safe("editor.draw", self.editor.draw), delay=120, period=10)
        self.server.scheduler.run_task(self, self._safe("streets.tick", self.streets.tick), delay=300, period=200)
        self.server.scheduler.run_task(self, self._safe("gps.tick", self.gps.tick), delay=60, period=10)
        self.server.scheduler.run_task(self, self._safe("newplayer.tick", self.newplayer.tick), delay=70, period=20)
        self.server.scheduler.run_task(self, self._safe("phone.tick", self.phone.tick), delay=40, period=1)  # photos being taken
        self.server.scheduler.run_task(self, self._safe("parkour.tick", self.parkour.tick), delay=40, period=4)
        self.server.scheduler.run_task(self, self._safe("arcade.tick", self.arcade.tick), delay=40, period=5)  # Spleef and races
        self.server.scheduler.run_task(self, self._watched("item collection", self.collection.scan), delay=600, period=1200)
        self.server.scheduler.run_task(self, self._watched("plot rentals", self.plotplus.tick), delay=1200, period=1200)
        self.server.scheduler.run_task(self, self._safe("mortgages.tick", self.mortgages.tick), delay=400, period=400)
        self.server.scheduler.run_task(self, self._safe("elevators.check_tools", self.elevators.check_tools), delay=1200, period=1200)
        self.server.scheduler.run_task(self, self._safe("jobs.tick", self.jobs.tick), delay=100, period=100)
        self.server.scheduler.run_task(self, self._safe("fishing.tick", self.fishing.tick), delay=100, period=60)  # fishing tournament announcements
        self.server.scheduler.run_task(self, self._safe("servercontrol.tick", self.servercontrol.tick), delay=20, period=20)
        self.server.scheduler.run_task(self, self._safe("uniforms.tick", self.uniforms.tick), delay=100, period=100)  # shifts end with the job; stray uniforms
        self.server.scheduler.run_task(self, self._safe("holidays.tick", self.holidays.tick), delay=20, period=20)  # midnight gifts, New Year
        self.server.scheduler.run_task(self, self._safe("legend.tick", self.legend.tick), delay=10, period=10)  # Beluga arrows, George's Armor
        self.server.scheduler.run_task(self, self._safe("traffic.tick", self.traffic.tick), delay=120, period=20)
        self.server.scheduler.run_task(self, self._safe("cars.tick", self.cars.tick), delay=40, period=10)  # drivers, strays
        self.server.scheduler.run_task(self, self._safe("dealers.tick", self.dealers.tick), delay=60, period=20)  # test drives
        self.server.scheduler.run_task(self, self._safe("parking.tick", self.parking.tick), delay=60, period=60)  # parked cars, paid time
        self.server.scheduler.run_task(self, self._safe("giant.tick", self.giant.tick), delay=20, period=1)  # players held by a giant
        self.server.scheduler.run_task(self, self._safe("giant.check_permissions", self.giant.check_permissions), delay=40, period=20)
        self.server.scheduler.run_task(self, self._safe("cosmetics.tick", self.cosmetics.tick), delay=TRAIL_TICKS, period=TRAIL_TICKS)
        self.server.scheduler.run_task(self, self._watched("updating floating texts", self.floating.update), delay=1400, period=1200)
        self.server.scheduler.run_task(self, self._watched("updating floating leaderboards", self.leaderboards.update), delay=1300, period=1200)
        self.server.scheduler.run_task(self, self._safe("moderation.tick", self.moderation.tick), delay=600, period=600)
        self.server.scheduler.run_task(self, self._safe("blocklog.tick", self.blocklog.tick), delay=20, period=20)
        self.server.scheduler.run_task(self, self._safe("announcements.tick", self.announcements.tick), delay=20, period=20)
        self.server.scheduler.run_task(self, self._safe("minigames.tick", self.minigames.tick), delay=600, period=600)
        self.server.scheduler.run_task(self, self._safe("backups.tick", self.backups.tick), delay=1200, period=1200)
        self.server.scheduler.run_task(self, self._safe("social.tick", self.social.tick), delay=600, period=600)
        self.server.scheduler.run_task(self, self._safe("bedwars.tick", self.bedwars.tick), delay=100, period=10)
        self.server.scheduler.run_task(self, self._safe("pvp.tick", self.pvp.tick), delay=100, period=5)
        self.server.scheduler.run_task(self, self._safe("raids.tick", self.raids.tick), delay=100, period=20)
        self.server.scheduler.run_task(self, self._safe("dungeons.tick", self.dungeons.tick), delay=100, period=10)
        self.server.scheduler.run_task(self, self._safe("pvp.builder.tick", self.pvp.builder.tick), delay=40, period=1)
        self.server.scheduler.run_task(self, self._watched("drawing the website map", self.livemap.tick), delay=200, period=40)  # website map
        self.server.scheduler.run_task(self, self._watched("a plot job (save/reset)", self.plots.tick, lambda: self.plots.jobs), delay=1, period=1)
        self.server.scheduler.run_task(self, self._safe("crashwatch.tick", self.crashwatch.tick), delay=20, period=20)
        self.server.scheduler.run_task(self, self._safe("calls.tick", self.calls.tick), delay=40, period=40)   # ringing
        self.server.scheduler.run_task(self, self._watched("the Build Contest", self.buildcontest.tick,
                                                          lambda: self.buildcontest.jobs or self.buildcontest.running()), delay=40, period=20)
        self.server.scheduler.run_task(self, self._safe("plots.check_tools", self.plots.check_tools), delay=400, period=200)  # plot tools come back if missing
        self.server.scheduler.run_task(self, self._safe("auction.tick", self.auction.tick), delay=600, period=600)
        self.register_events(self)
        # Minecraft's "Days played" line under the coordinates counts 20-minute game days, not real days,
        # which reads like a broken streak. Real daily streaks are in /daily and on profiles.
        self.server.scheduler.run_task(self, lambda: self.server.dispatch_command(self.server.command_sender, "gamerule showdaysplayed false"), delay=40)
        self.server.scheduler.run_task(self, self._safe("economy.tick", self.economy.tick), delay=HUD_TICKS, period=HUD_TICKS)
        self.server.scheduler.run_task(self, self._safe("bank.tick", self.bank.tick), delay=300, period=200)
        self.server.scheduler.run_task(self, self._safe("govrecords.tick", self.govrecords.tick), delay=600, period=200)
        self.server.scheduler.run_task(self, self._safe("police.tick", self.police.tick), delay=100, period=20)  # prisoners, overdue fines
        self.server.scheduler.run_task(self, self._safe("fire.tick", self.fire.tick), delay=110, period=20)  # fires, clean-up, trucks
        self.server.scheduler.run_task(self, self._safe("fire.spray", self.fire.spray_tick), delay=110, period=4)  # water, only while someone sprays
        self.server.scheduler.run_task(self, self._safe("npcs.tick", self.npcs.tick), delay=HOLD_TICKS, period=HOLD_TICKS)
        self.server.scheduler.run_task(self, self._safe("plans.tick", self.plans.tick), delay=CHECK_TICKS, period=CHECK_TICKS)
        self._base = settings.WEBSITE.rstrip("/")
        if not settings.SECRET or settings.SECRET.startswith("PASTE_"):
            self.logger.warning("GalaxyLink is missing its secret. Download a fresh build from the website team.")
            return
        threading.Thread(target=self._ping, daemon=True).start()
        # Voice chat: positions out, name-tag icons in.
        self._voice = VoiceLink(self, self._base, settings.SECRET)
        self._voice.start()

    # ---------- Name tags and chat ----------
    def compose_tag(self, player, icon):
        """Above the head:
            [👑 OWNER]        rank (in the rank's color), only if they have one
            🎤 player1        voice icon, then the name in the rank's color
        The money line under it is the score tag (economy.py)."""
        bw = getattr(self, "bedwars", None)
        team_name = bw.name_tag(player) if bw is not None else None
        if team_name:  # in Bedwars: the name in the team colour
            return f"§r{icon} {team_name}" if icon else team_name
        style = self.ranks.display_tag(player)  # only the tag with the best priority (e.g. OWNER over PRO+)
        tags = [tag_text(style)] if style else []
        name = f"{name_text(player.name, style)}§r"
        if icon:
            name = f"§r{icon} {name}"
        return "§r ".join(tags) + "§r\n" + name if tags else name

    def refresh_tags(self):
        """Puts every player's name tag right. Done a tick later (and once, however many ask), not inside the join, death or
        form that asked: changing a player's name tag in the middle of an event is the kind of thing that can crash the server."""
        if getattr(self, "_tags_queued", False):
            return
        self._tags_queued = True

        def run():
            self._tags_queued = False
            try:
                if self._voice:
                    self._voice._apply_icons()
                else:
                    for p in self.server.online_players:
                        p.name_tag = self.compose_tag(p, None)
            except Exception as e:
                self.logger.warning(f"Name tags failed: {type(e).__name__}: {e}")
        self.server.scheduler.run_task(self, run, delay=1)

    # ---------- operator on/off from the website (Control Panel, owner only) ----------
    # Operator status saved by an old Realm lives in the player's own data, so the server's /deop
    # can't remove it. Setting it on the player directly does. Offline players get it when they join.
    def _pending_ops_file(self):
        from pathlib import Path
        folder = Path(self.data_folder)
        folder.mkdir(parents=True, exist_ok=True)
        return folder / "pending_ops.json"

    def _pending_ops(self):
        try:
            return json.loads(self._pending_ops_file().read_text("utf-8"))
        except Exception:
            return {}

    def _save_pending_ops(self, data):
        try:
            self._pending_ops_file().write_text(json.dumps(data), "utf-8")
        except Exception as e:
            self.logger.warning(f"Couldn't save the operator change: {e}")

    def _apply_op(self, player, op):
        player.is_op = op
        safe = player.name.replace('"', "")
        try:  # keep the server's own operator list in step
            self.server.dispatch_command(self.server.command_sender, f'{"op" if op else "deop"} "{safe}"')
        except Exception:
            pass
        player.send_message("§aYou're now an operator." if op else "§eYou're no longer an operator.")

    def set_operator(self, xuid, name, op, by):
        player = next((p for p in self.server.online_players if str(p.xuid) == xuid), None)
        if player:
            self._apply_op(player, op)
            self.logger.info(f"[Website] {by} {'made' if op else 'removed'} operator {'' if op else 'from '}{player.name}")
        else:
            pending = self._pending_ops()
            pending[xuid] = op
            self._save_pending_ops(pending)
            self.logger.info(f"[Website] {by}: {name} will {'become' if op else 'stop being'} an operator when they next join")

    @event_handler
    def on_player_login(self, event: PlayerLoginEvent):
        # maintenance mode: only the owner can join (refused before they get in, with the owner's message)
        if not self.servercontrol.can_login(event.player):
            event.kick_message = self.servercontrol.kick_text()
            event.cancel()

    @event_handler
    def on_player_join(self, event: PlayerJoinEvent):
        player = event.player
        if not self.servercontrol.can_login(player):  # in case the login check was skipped
            later(self, player, lambda p: p.kick(self.servercontrol.kick_text()), 1)   # not inside the join event itself
            return
        brand_new = self.progress.load(player.xuid) is None
        try:   # a cleaner join line in chat: [+] Name (welcome for brand-new players)
            event.join_message = (f"§8[§a+§8] §f{player.name} §7joined for the first time. Say hi!" if brand_new
                                  else f"§8[§a+§8] §7{player.name}")
        except Exception:
            pass
        later(self, player, self.uniforms.on_join, 20)  # a work shift cut short (left or a restart): clothes back
        later(self, player, self.penguins.on_join, 40)  # normal speed and hearts (a fresh player object, only if they're still online)
        try:
            self.dungeons.on_join(player)   # logged off inside a dungeon: back to spawn
        except Exception as e:
            self.logger.warning(f"dungeons.on_join failed: {e}")
        welcomed = False
        try:
            self.social.on_join(player)   # friends and link status from the website (in the background)
            self.mail.on_join(player)     # unread messages and notifications for the Mail button
            if getattr(self, "pets", None) is not None:
                self.pets.sync(player.xuid)   # My Pets on their website profile
        except Exception as e:
            self.logger.warning(f"Social on join failed: {e}")
        try:
            welcomed = self.welcome.on_join(player, brand_new)  # full-screen welcome screen; frozen until Continue
        except Exception as e:
            self.logger.warning(f"Welcome screen failed: {e}")
        if welcomed:
            later(self, player, self.welcome.show, 30)  # once the game has loaded (if it hasn't yet, the menu tries again)
            for fn in (self.support.on_join, self.market.on_join, self.visits.on_join, self.winter.on_join, self.postoffice.on_join,
                       self.holidays.on_join):
                self.welcome.after(player, fn)   # once they press Continue
        else:
            later(self, player, self.welcome.give_compass, 60)   # everyone's phone in the last hotbar slot (2.191)
            later(self, player, self.support.on_join, 60)  # staff answers to /support
            later(self, player, self.market.on_join, 80)   # items from buy orders
            later(self, player, self.visits.on_join, 100)  # Visit picked on the website
            later(self, player, self.winter.on_join, 120)  # today's winter gift (December)
            later(self, player, self.holidays.on_join, 140)  # today's holiday gift
            later(self, player, self.postoffice.on_join, 140)  # letters and parcels waiting at the Post Office
        pending = self._pending_ops()
        if str(player.xuid) in pending:
            try:
                self._apply_op(player, bool(pending.pop(str(player.xuid))))
            finally:
                self._save_pending_ops(pending)
        self.ranks.apply_permissions(player)
        self.server.scheduler.run_task(self, self.ranks.refresh_pictures, delay=40)  # a new gradient name gets its pictures
        self.economy.on_join(player)
        self.plans.bill(player)
        self.plots.on_join(player)
        self.minigames.on_join(player)
        self.buildcontest.on_join(player)  # back to your plot, or your items back after a contest
        self.arcade.on_join(player)  # items back after Spleef or a race
        self.announcements.on_join(player)
        self.moderation.on_join(player)
        self.progress.on_join(player)
        try:
            self.packs.on_join(player)
        except Exception as e:
            self.logger.warning(f"Packs on join failed: {e}")
        if brand_new:  # very first join: welcome kit (after the welcome screen)
            if welcomed:
                self.welcome.after(player, self.servercontrol.welcome)
                self.welcome.after(player, self.newplayer.begin)   # First Steps: ID, job, bank, home
            else:
                later(self, player, self.servercontrol.welcome, 40)
                later(self, player, self.newplayer.begin, 45)
        self.shopchests.on_join(player)
        self.elevators.check_tool(player)
        self.cosmetics.on_join(player)
        try:
            self.legend.on_join(player)
        except Exception as e:
            self.logger.warning(f"Legend on join failed: {e}")
        later(self, player, self.giant.on_join, 40)  # giant size back (or normal, for anyone who lost it)
        try:
            self.gamechat.on_join(player, self.cosmetics.join_text(player))   # "Steve joined the game" in #Chat on the website
        except Exception as e:
            self.logger.warning(f"Chat join line failed: {e}")
        self.bedwars.on_join(player)  # items from a Bedwars game they disconnected from come back
        self.pvp.on_join(player)      # ...and from PvP
        self.trades.on_join(player)   # trade items bought or returned while they were offline
        later(self, player, self.fire.on_join, 20)  # a hose left over from a shift goes back
        later(self, player, self.police.on_join, 60)  # unpaid fines; prisoners back to their cell; court sentences start
        player.send_message("§7Need help? Type §e/guide§7 for server info, rules and commands.")
        self.refresh_tags()
        if self._voice:
            self._voice.send_seen([player])
            from endstone_galaxylink.heads import send_head
            later(self, player, lambda p: send_head(self, p), 40)  # head for the website

    @event_handler
    def on_player_quit(self, event: PlayerQuitEvent):
        p = event.player
        try:
            event.quit_message = f"§8[§c-§8] §7{p.name}"
        except Exception:
            pass
        # each one on its own, so one problem doesn't stop the others
        for part in ("ranks.forget", "plates.on_quit", "galaxymap.on_quit", "parkour.on_quit", "collection.on_quit", "gps.on_quit",
                     "teleports.on_quit", "progress.on_quit", "bedwars.on_quit", "penguins.on_quit", "welcome.on_quit", "social.on_quit", "mail.on_quit",
                     "pets.on_quit", "portals.on_quit", "sift.on_quit", "borders.on_quit", "calls.on_quit", "pvp.on_quit", "raids.on_quit", "dungeons.on_quit", "gamechat.on_quit", "legend.on_quit", "giant.on_quit", "postoffice.on_quit", "bank.on_quit", "arcade.on_quit", "cars.on_quit", "police.on_quit", "fire.on_quit", "phone.on_quit", "newplayer.on_quit", "roads.on_quit", "traffic.on_quit", "editor.on_quit"):
            obj, fn = part.split(".")
            try:
                getattr(getattr(self, obj), fn)(p)
            except Exception as e:
                self.logger.warning(f"{part} on quit failed: {e}")
        # forget small per-player notes (they'd pile up over weeks otherwise)
        uid = str(p.unique_id)
        for obj, names in (("elevators", ("last_tap", "pending")), ("plots", ("inside",)), ("cosmetics", ()),):
            o = getattr(self, obj, None)
            for n in names:
                d = getattr(o, n, None)
                try:
                    if isinstance(d, dict):
                        d.pop(uid, None)
                        d.pop(p.unique_id, None)
                except Exception:
                    pass
        try:
            self.elevators.crouching.discard(uid)
            self.plots.highlight.discard(uid)
        except Exception:
            pass

    @event_handler
    def on_player_respawn(self, event: PlayerRespawnEvent):
        self.bedwars.on_respawn(event.player)
        self.pvp.on_respawn(event.player)
        self.arcade.on_respawn(event.player)
        self.police.on_respawn(event.player)  # prisoners go back to their cell

    @event_handler
    def on_drop_item(self, event: PlayerDropItemEvent):
        if self.buildcontest.on_drop(event):  # nothing leaves the Build Contest
            return
        if self.arcade.on_drop(event):  # ...or Spleef and races
            return
        if self.pvp.on_drop(event):  # or PvP
            return
        if self.fishing.on_drop(event):  # no handing fish over during a fishing tournament
            return
        self.bedwars.on_drop(event)  # the Leave Bedwars item can't be dropped

    @event_handler
    def on_player_death(self, event: PlayerDeathEvent):
        self.legend.on_death(event)  # "struck down by ... George the Sword"
        self.giant.on_death(event)  # "eaten by ... the giant"
        self.arcade.on_death(event.player)  # out of Spleef or a race
        self.teleports.on_death(event.player)
        self.progress.on_death(event.player)

    @event_handler
    def on_actor_death(self, event: ActorDeathEvent):
        """A player defeated a mob: counts for stats, quests and achievements. (A pet that died leaves My Pets.)"""
        if getattr(self, "raids", None) is not None and self.raids.on_death(event):  # the raid boss itself (kept alive by the raid)
            return
        try:
            from_dungeon = "gx_dungeon_mob" in event.actor.scoreboard_tags
        except Exception:
            from_dungeon = False
        if getattr(self, "pets", None) is not None and not hasattr(event.actor, "xuid"):
            try:
                self.pets.on_death(event.actor)
            except Exception:
                pass
        try:
            killer = event.damage_source.actor
        except Exception:
            return
        if killer is None or not hasattr(killer, "xuid") or hasattr(event.actor, "xuid"):
            return
        player = self.server.get_player(killer.unique_id) if hasattr(killer, "unique_id") else None
        if player is not None:
            self.progress.on_kill(player, event.actor.type)
            if not from_dungeon:   # (no job money for dungeon monsters: the dungeon pays its own loot)
                self.jobs.on_kill(player, event.actor.type, short_id(event.actor.type) in HOSTILE)

    @event_handler
    def on_interact_actor(self, event: PlayerInteractActorEvent):
        if self.bedwars.on_interact_actor(event):  # Bedwars Item Shop
            return
        if self.giant.on_interact_actor(event):  # a giant picks a player up / eats them (LT)
            return
        if self.police.on_interact_actor(event):  # an officer crouching + tapping a player: police actions
            return
        if self.cards.on_interact(event):  # crouch + tap a player: their card
            return
        if self.penguins.on_interact_actor(event):  # only a penguin's owner can use it
            return
        if self.cars.on_interact_actor(event):  # getting into a car (driver needs a key and a license)
            return
        if self.npcs.npc_id(event.actor) is not None:
            return self.npcs.on_interact(event)
        self.plots.on_interact_actor(event)  # animals, armor stands, chest minecarts in someone's plot

    @event_handler
    def on_actor_knockback(self, event: ActorKnockbackEvent):
        self.pvp.on_knockback(event)  # PvP's own knockback feel

    @event_handler
    def on_pickup(self, event: PlayerPickupItemEvent):
        if self.pvp.on_pickup(event):  # no picking things up in PvP
            return
        self.fishing.on_pickup(event)  # a fish reeled in during a fishing tournament

    @event_handler
    def on_actor_teleport(self, event: ActorTeleportEvent):
        self.penguins.on_teleport(event)  # pets wait outside spawn

    @event_handler
    def on_item_consume(self, event: PlayerItemConsumeEvent):
        if self.penguins.on_consume(event):  # potato chips powers
            return
        self.restaurants.on_consume(event)  # "+10 hunger" for any food

    @event_handler
    def on_actor_damage(self, event: ActorDamageEvent):
        if self.legend.on_damage(event):  # George's Armor: nothing can hurt the wearer (before Bedwars, PvP, everything)
            return
        if self.giant.on_damage(event):  # a giant picks a player up / eats them (RT); held players are safe
            return
        if self.arcade.on_damage(event):  # nobody gets hurt in Spleef or a race
            return
        self.sift.piles.on_damage(event)  # hitting a Blub pile knocks it over (never cancels the hit)
        if self.welcome.on_damage(event):  # nobody gets hurt on the welcome screen
            return
        if self.raids.on_damage(event):  # hits on a raid boss count as raid damage
            return
        if self.dungeons.on_damage(event):  # dungeon lives (a knock-out instead of a death), no player-vs-player
            return
        if self.bedwars.on_damage(event):  # Bedwars deaths, teams and the waiting room
            return
        if self.pvp.on_damage(event):  # PvP fights, deaths and the lobby
            return
        if self.penguins.on_damage(event):  # only a penguin's owner can hurt it
            return
        self.npcs.on_damage(event)
        self.plots.on_damage(event)

    # ---------- plot protection ----------
    @event_handler
    def on_block_break(self, event: BlockBreakEvent):
        if self.blocklog.on_break(event):  # block inspector
            return
        if self.dungeons.on_block(event):  # a dungeon's blocks stay as they are
            return
        if self.bedwars.on_break(event):  # beds and the arena
            return
        if self.pvp.on_break(event):  # PvP arenas (only blocks placed in a Build fight can be broken)
            return
        if self.buildcontest.on_block(event, False):  # the Build Contest arena (no job money for Creative building)
            return
        if self.arcade.on_block(event, False):  # the Spleef arena (only the snow floors, only during a game)
            return
        if self.crates.on_break(event):  # crates can't be broken
            return
        if getattr(self, "elevators", None) is not None and self.elevators.on_break(event):   # cabin floors can't be broken
            return
        self.shopchests.on_break(event)
        if event.cancelled:
            return
        if self.logosigns.on_break(event):  # a Logo Sign (and the wall that holds it) comes down through its menu
            return
        if self.roads.on_break(event):  # the Road Builder never breaks anything
            return
        if self.editor.on_break(event):  # the Editor Wand never breaks anything
            return
        if self.traffic.on_break(event):  # traffic signs and lights come down through their menu
            return
        if self.streets.on_break(event):  # a street sign comes down through its menu
            return
        self.registers.on_break(event)  # a set-up Cash Register: only its owner may remove it
        self.baskets.on_break(event)  # an Anti-Theft Alarm that's on: only its owner may remove it
        if event.cancelled:
            return
        self.fuel.on_break(event)  # a gas station's pump: only its owner may remove it
        self.tuning.on_break(event)  # a tuning shop's station: only its owner may remove it
        self.freight.on_break(event)  # a Loading Dock: only its owner, and only when it's empty
        self.parking.on_break(event)  # a parking meter, pay station or No Parking sign: only its owner or staff
        self.dealers.on_break(event)  # a Dealer Desk: only its owner, and only with an empty lot
        if event.cancelled:
            return
        self.plots.on_break(event)
        if not event.cancelled:  # only once the break is really allowed (and only staff may break them):
            self.plates.on_break(event)  # a command plate that's broken stops being one
            self.parkour.on_break(event)  # ...and a parkour plate leaves its course
        self.blocklog.log_break(event)
        if not event.cancelled:
            self.progress.on_break(event.player, event.block.type, states_of(event.block))
            try:   # skills (not for blocks a player placed: no placing and breaking stone for Mining XP)
                b = event.block
                placed = (b.dimension.name, b.x, b.y, b.z) in self.jobs.placed
                self.skills.on_break(event.player, b.type, states_of(b), placed)
            except Exception as e:
                self.logger.error(f"Skills on break: {e}")
            self.jobs.on_break(event.player, event.block)
            self.construction.on_broken(event.block)  # a building crew's chest that's gone is forgotten
            self.glassdoors.on_break(event)  # the other half of a Glass Door goes too
            self.fire.on_break(event)  # fire station blocks and Fire Alarms are forgotten
            self.police.on_break(event)  # a removed Jail Bunk, desk or bench is forgotten
            self.pizzatrays.on_break(event)  # a Pizza Tray's slices go to whoever broke it
            self.furniture.on_break(event)  # ...and of a Bed or Fridge (and the fridge's food)
            self.pets.care.on_break(event)  # a Pet Bed or Food Bowl is forgotten (a bowl's food goes to whoever broke it)

    @event_handler
    def on_block_place(self, event: BlockPlaceEvent):
        if self.blocklog.on_place(event):
            return
        if self.dungeons.on_block(event):
            return
        if self.bedwars.on_place(event):  # the arena keeps track of placed blocks
            return
        if self.pvp.on_place(event):  # PvP Build fights keep track of placed blocks
            return
        if self.buildcontest.on_block(event, True):
            return
        if self.arcade.on_block(event, True):
            return
        if self.traffic.on_place(event):  # only admins put up traffic signs and lights
            return
        self.plots.on_place(event)
        self.blocklog.log_place(event)
        if not event.cancelled:
            self.fire.on_place(event)  # fire station blocks, hydrants and Fire Alarms register themselves
            self.police.on_place(event)  # police and court furniture registers itself
            self.logosigns.on_placed(event)  # a Logo Sign, Banner or Hanging Sign asks what goes on it
            self.traffic.on_placed(event)  # traffic signs and lights get their poles
            self.streets.on_placed(event)  # a Street Sign asks for its name
            self.parking.on_placed(event)  # a No Parking sign starts working; a meter says how to set it up
            self.furniture.on_placed(event)  # a Bed's head or a Fridge's top half
            self.pets.care.on_placed(event)  # Pet Beds and Food Bowls are remembered for the pets
            self.progress.on_place(event.player)
            self.jobs.on_place(event.player, event.block)

    @event_handler
    def on_interact(self, event: PlayerInteractEvent):
        if self.blocklog.on_interact(event):  # block inspector
            return
        if self.giant.on_interact(event):  # a giant holding someone eats them (LT)
            return
        if event.has_item and self.bedwars.on_use(event):  # the Leave Bedwars item
            return
        if event.has_item and self.pvp.on_use(event):  # the PvP hotbar and the pearl cooldown
            return
        if event.has_item and self.hotels.on_use(event):  # a hotel's Key Card
            return
        if event.has_item and self.portals.on_interact(event):  # the Portal Axe
            return
        if event.has_item and self.borders.on_interact(event):  # the Border Axe
            return
        if event.has_item and self.roads.on_interact(event):  # the Road Builder
            return
        if event.has_item and self.editor.on_interact(event):  # the Editor Wand
            return
        if event.has_item and self.cars.on_use(event):  # the Car Horn (while driving)
            return
        if event.has_item and self.fire.on_use(event):  # the Fire Hose and Fire Extinguishers
            return
        if self.buildcontest.on_interact(event):  # no ender chests while building
            return
        if self.crates.on_interact(event) or self.shopchests.on_interact(event):  # crates and shop chests
            return
        if self.logosigns.on_interact(event):  # Logo Signs: tap to change (nobody can turn or empty the frames)
            return
        if self.traffic.on_interact(event):  # traffic lights, speed limit signs, street lights
            return
        if self.streets.on_interact(event):  # street signs: tap the pole to change them
            return
        if self.registers.on_interact(event):  # Cash Registers (shop checkout, cashiers)
            return
        if self.baskets.on_interact(event):  # Anti-Theft Alarms and Shopping Basket blocks
            return
        if self.postoffice.on_interact(event):  # Mailboxes (Post Office)
            return
        if self.bank.on_interact(event):  # ATMs and Bank Counters
            return
        if self.fuel.on_interact(event):  # Fuel Pumps (gas stations)
            return
        if self.restaurants.on_interact(event):  # Cooking Stoves: a restaurant's Chefs may cook in its plot
            return
        if self.fire.on_interact(event):  # Fire Desk, Gear Locker, Fire Hydrant, Fire Alarm
            return
        if self.hotels.on_interact(event):  # Front Desks and Key Card Locks (hotels)
            return
        if self.police.on_interact(event):  # Police Desk, Jail Bunk, Cell Door, Wanted Board, Judge's Bench, Witness Stand
            return
        if self.tuning.on_interact(event):  # Tuning Stations (tuning shops)
            return
        if self.freight.on_interact(event):  # Loading Docks (freight)
            return
        if self.parking.on_interact(event):  # Parking Meters, Pay Stations and No Parking signs
            return
        if self.dealers.on_interact(event):  # Dealer Desks (car dealerships)
            return
        if self.elevators.on_interact(event):  # call buttons and the floor panel
            return
        if self.potm.on_interact(event):  # Voting Computers (Player of the Month)
            return
        if self.minigames.on_interact(event):  # Minigame Computer
            return
        # 2.195: the Phone and an old Menu compass come after the blocks above, so tapping an elevator button, a shop
        # chest or a register with the phone in hand uses that block instead of opening the phone
        if event.has_item and self.welcome.on_use(event):  # an old Menu compass: turns into the phone
            return
        if event.has_item and self.phone.on_use(event):  # the Phone
            return
        self.plots.on_interact(event)
        room = self.hotels.check(event)  # hotel rooms: only the guest (and staff) get in
        if room == "stop":
            return
        if room != "pass" and self.furniture.check_lock(event):  # a Door Lock keeps the door next to it shut for people who don't live there
            return
        self.glassdoors.on_interact(event)  # Glass Door: open/close and its top half (after the plot rules)
        self.pizzatrays.on_interact(event)  # Pizza Tray (after the plot rules)
        self.furniture.on_interact(event)  # Home Furniture: sit, sleep, fridge, oven, sink, TV (after the plot rules)
        self.pets.care.on_interact(event)  # Food Bowls: fill with Pet Food (after the plot rules)

    @event_handler
    def on_actor_explode(self, event: ActorExplodeEvent):
        self.buildcontest.on_explode(event)
        self.logosigns.on_explode(event)
        self.streets.on_explode(event)
        self.traffic.on_explode(event)
        self.plots.on_explode(event)

    @event_handler
    def on_block_explode(self, event: BlockExplodeEvent):
        self.buildcontest.on_explode(event)
        self.logosigns.on_explode(event)
        self.streets.on_explode(event)
        self.traffic.on_explode(event)
        self.plots.on_explode(event)

    if BlockPistonExtendEvent is not None:
        @event_handler
        def on_piston_extend(self, event: BlockPistonExtendEvent):
            self.plots.on_piston(event)

        @event_handler
        def on_piston_retract(self, event: BlockPistonRetractEvent):
            self.plots.on_piston(event)

    @event_handler
    def on_flow(self, event: BlockFromToEvent):
        if self.buildcontest.on_flow(event):
            return
        self.plots.on_flow(event)

    @event_handler
    def on_player_chat(self, event: PlayerChatEvent):
        if self.moderation.on_chat(event):  # muted players can't chat
            return
        self.afk.activity(event.player)
        raw = event.message  # before the filter scrambles anything (the website filters it again)
        self.chatfilter.on_chat(event)  # scrambles bad words with §k (when it's on)
        try:
            self.streets.on_chat(event)  # addresses on our streets are shown in green
        except Exception as e:
            self.logger.warning(f"Addresses in chat: {e}")
        pics = getattr(self, "ranktags", None)
        style = self.ranks.display_tag(event.player)
        badge = pics.glyphs_for(tag_spec(style)) if pics is not None and pics.chat_pictures and style else None
        if badge:
            # Discord style: a name line with the rank badge (a picture), then each message on its own line in the
            # normal Minecraft font (Bedrock uses a small font for a whole line once it has a picture in it).
            # More messages from the same person within 2 minutes skip the name line.
            p = event.player
            now = time.time()
            last = getattr(self, "_last_chat", None)
            if not last or last[0] != str(p.xuid) or now - last[1] > 120:
                header = self.ranks.chat_header(p)
                for r in event.recipients:
                    try:
                        r.send_message(header)
                    except Exception:
                        pass
            self._last_chat = (str(p.xuid), now)
            event.format = "§f{1}"
            self.logger.info(f"<{p.name}> {event.message}")
        else:
            event.format = self.ranks.chat_format(event.player)
        if not event.is_cancelled and getattr(self, "gamechat", None) is not None:
            self.gamechat.to_website(event.player, raw)  # shows in #Chat on galaxymc.us

    @event_handler
    def on_actor_spawn(self, event: ActorSpawnEvent):
        pets = getattr(self, "pets", None)
        if pets is not None:
            pets.on_spawn(event)  # babies of tamed pets belong to the same owner
        floating = getattr(self, "floating", None)
        if floating is not None and floating.expecting is not None:
            floating.on_spawn(event)  # the floating label we're summoning right now
        cars = getattr(self, "cars", None)
        if cars is not None and cars.expecting is not None:
            cars.on_spawn(event)  # the car we're bringing out right now
        npcs = getattr(self, "npcs", None)
        if npcs is not None and npcs.expecting is not None:
            npcs.on_spawn(event)  # the shop NPC we're summoning right now

    @event_handler
    def on_player_command(self, event: PlayerCommandEvent):
        if not event.command.lstrip("/").lower().startswith("afk"):
            self.afk.activity(event.player)
        if self.giant.on_command(event):  # no commands while a giant holds you
            return
        if self.bedwars.on_command(event):  # only a few commands work during Bedwars
            return
        if self.pvp.on_command(event):  # ...and in PvP
            return
        if self.buildcontest.on_command(event):  # no teleporting out of the Build Contest
            return
        if self.arcade.on_command(event):  # ...or out of Spleef and races
            return
        if self.police.on_command(event):  # ...or out of jail
            return
        self.moderation.on_command(event)  # muted players can't /msg or /me

    def _party(self, sender, args):
        args = " ".join(args).split()   # "/party invite Steve" arrives as one piece of text
        sub = (args[0].lower() if args else "")
        if sub == "accept":
            return self.social.accept(sender)
        if sub == "leave":
            return self.social.leave_party(sender)
        if sub == "invite" and len(args) > 1:
            target = self.server.get_player(" ".join(args[1:]))
            if target is None:
                return sender.send_message("§cThat player isn't online.")
            return self.social.invite(sender, target)
        self.welcome.open_menu(sender)
        st = self.welcome.state(sender)
        if st is not None:
            self.welcome.go(sender, "social", 2)

    def _phone_after(self, fn):
        """Gives the phone back (locked in slot 9) a moment after a minigame gives a player their things back."""
        def run(player, *args, **kwargs):
            out = fn(player, *args, **kwargs)
            try:
                from endstone_galaxylink.safety import later
                later(self, player, self.welcome.give_compass, 10)
            except Exception:
                pass
            return out
        return run

    def _safe(self, what, fn):
        """A repeating task that can't break the server: an error is logged (once a minute at most) and the task
        keeps running next time."""
        last = [0.0]

        def run():
            try:
                return fn()
            except Exception as e:
                if time.time() - last[0] > 60:
                    last[0] = time.time()
                    self.logger.warning(f"{what} failed: {type(e).__name__}: {e}")
        return run

    def _watched(self, what, fn, only_if=None):
        """Runs a scheduled task, noting it for the crash report while it runs (errors are logged, not raised)."""
        cw = self.crashwatch
        last = [0.0]

        def run():
            if only_if is not None and not only_if():
                try:   # idle: no bookkeeping, but an error must still not escape (the server would print its whole traceback every tick)
                    return fn()
                except Exception as e:
                    if time.time() - last[0] > 60:
                        last[0] = time.time()
                        self.logger.warning(f"{what} failed: {type(e).__name__}: {e}")
                return
            cw.mark(what)
            t0 = time.perf_counter()
            try:
                return fn()
            except Exception as e:
                if time.time() - last[0] > 60:
                    last[0] = time.time()
                    self.logger.warning(f"{what} failed: {type(e).__name__}: {e}")
            finally:
                cw.mark("idle")
                diag = getattr(self, "diagnostics", None)
                if diag is not None:
                    diag.timed(what, (time.perf_counter() - t0) * 1000)
        return run

    def _guide(self, sender, args):
        """/guide for yourself, or /guide <player> from a command block / the console (e.g. guide @p under a pressure plate)."""
        name = " ".join(args).strip().strip('"')
        if name and (not isinstance(sender, Player) or sender.is_op):
            target = self.server.get_player(name)
            if target is None:
                sender.send_message(f"No online player called {name}.")
                return
            return self.help.open(target)
        if not isinstance(sender, Player):
            sender.send_message("Usage from a command block or the console: guide <player>  (e.g. guide @p)")
            return
        self.help.open(sender)

    def _remove_old_friendbot(self):
        """Older versions ran an Xbox friend bot and downloaded Java and the bot into the plugin folder (about
        60 MB). It was removed: delete those files once, in the background, so the space comes back."""
        import shutil
        from pathlib import Path
        folder = Path(self.data_folder) / "friendbot"
        if folder.is_dir():
            threading.Thread(target=lambda: shutil.rmtree(folder, ignore_errors=True), name="remove-friendbot", daemon=True).start()
            self.logger.info("Removed the old friend bot files (BisectHosting's Xbox Broadcast is used instead).")

    def on_disable(self) -> None:
        # Each step on its own: an error in one must not skip the rest (the world must be released, the database closed and
        # the "still running" note removed, or the next start reports a crash that didn't happen).
        def step(what, fn):
            try:
                fn()
            except Exception as e:
                try:
                    self.logger.warning(f"Stopping: {what} failed: {type(e).__name__}: {e}")
                except Exception:
                    pass
        g = lambda name: getattr(self, name, None)
        if g("backups"):
            step("backups", self.backups.stopping)   # never leave the world held ("save hold")
        if g("blocklog"):
            step("block log", self.blocklog.flush)
        if g("progress"):
            step("progress", self.progress.save)
        if g("jobs"):
            step("jobs", self.jobs.save)
        if g("diagnostics"):
            step("diagnostics", self.diagnostics.stopping)
        if g("sift"):
            step("sift", self.sift.stopping)
        if g("livemap"):
            step("live map", self.livemap.stopping)   # chunks held for a map redraw are let go (no ticking area left behind)
        if g("pvp"):
            step("pvp", self.pvp.stopping)
        if g("raids"):
            step("raids", self.raids.stopping)
        if g("dungeons"):
            step("dungeons", self.dungeons.stopping)
        if g("_voice"):
            step("website sync", self.economy.sync)
            step("website link", self._voice.stop)
        if g("economy"):
            step("economy database", self.economy.db.close)
        if g("crashwatch"):
            step("crash watch", self.crashwatch.stopped)

    # ---------- Website requests (run on a background thread) ----------
    def _request(self, path, body=None):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(
            self._base + path,
            data=data,
            method="POST" if data is not None else "GET",
            headers={
                "Authorization": "Bearer " + settings.SECRET,
                "Content-Type": "application/json",
                "User-Agent": "GalaxyLink-Endstone/" + VERSION,
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as res:
                return res.status, json.loads(res.read().decode("utf-8") or "{}")
        except urllib.error.HTTPError as e:
            try:
                payload = json.loads(e.read().decode("utf-8") or "{}")
            except ValueError:
                payload = {}
            return e.code, payload

    def _ping(self):
        try:
            status, data = self._request("/api/plugin/ping")
            if status == 200:
                self.logger.info("Connected to the GalaxySMP website. /link is ready.")
            else:
                self.logger.warning(f"Website answered {status}: {data.get('error', data)}")
        except Exception as e:  # network problems
            self.logger.warning(f"Could not reach the website at {self._base}: {e}")

    # ---------- /link ----------
    def on_command(self, sender: CommandSender, command: Command, args: list[str]) -> bool:
        name = command.name
        player_only = {"pay", "shop", "sell", "ah", "baltop", "shopnpc", "ranks", "tpa", "tpahere", "tpaccept",
                       "tpdeny", "spawn", "setspawn", "home", "sethome", "delhome", "homes", "back", "plan", "plot", "plotaxe", "minigames", "tpd", "plate",
                       "report", "mod", "inspect", "rollback", "daily", "quests", "achievements", "stats", "leaderboard", "jobs", "crates", "elevator",
                       "shift", "whois", "support", "map", "parkour", "warp", "setwarp", "delwarp", "goal", "votecomputer", "menu", "party", "p", "call", "pet", "business", "government", "phone", "gps", "street"}
        if name in player_only and not isinstance(sender, Player):
            sender.send_message(f"/{name} can only be used in game.")
            return True
        if name == "money":
            self.economy.cmd_money(sender, args)
            return True
        if name == "pay":
            self.economy.cmd_pay(sender, args)
            return True
        if name in ("setmoney", "addmoney", "takemoney"):
            self.economy.cmd_admin(sender, name, args)
            return True
        if name == "baltop":
            self.economy.open_top(sender)
            return True
        if name == "shop":
            self.shop.open(sender)
            return True
        if name == "sell":
            self.shop.cmd_sell(sender, args)
            return True
        if name == "ah":
            self.auction.command(sender, args)
            return True
        tp = self.teleports
        simple = {
            "guide": lambda: self._guide(sender, args),
            "menu": lambda: self.welcome.open_menu(sender),
            "sift": lambda: self.sift.command(sender, args),
            "portal": lambda: self.portals.command(sender, " ".join(args).split()),
            "border": lambda: self.borders.command(sender, args),
            "party": lambda: self._party(sender, args),
            "call": lambda: self.calls.command(sender, args),
            "pet": lambda: self.pets.command(sender, args),
            "p": lambda: self.social.party_chat(sender, " ".join(args).strip()) if args else sender.send_message("§eUsage: /p <message>"),
            "tpa": lambda: tp.request(sender, args, "to"),
            "tpahere": lambda: tp.request(sender, args, "here"),
            "tpaccept": lambda: tp.accept(sender, args),
            "tpdeny": lambda: tp.deny(sender, args),
            "spawn": lambda: tp.spawn(sender),
            "setspawn": lambda: tp.set_spawn(sender),
            "home": lambda: tp.home(sender, args),
            "sethome": lambda: tp.set_home(sender, args),
            "delhome": lambda: tp.del_home(sender, args),
            "homes": lambda: tp.list_homes(sender),
            "back": lambda: tp.go_back(sender),
            "plan": lambda: sender.send_message(self.plans.describe(sender)),
            "plot": lambda: self.plots.command(sender, args),
            "plotaxe": lambda: self.plots.give_axe(sender),
            "plate": lambda: self.plates.command(sender, args),
            "rtp": lambda: self.teleports.rtp_command(sender, args),
            "support": lambda: self.support.command(sender, args),
            "map": lambda: self.galaxymap.command(sender, args),
            "parkour": lambda: self.parkour.command(sender, args),
            "minigames": lambda: self.minigames.open(sender),
            "bedwars": lambda: self.bedwars.command(sender, args),
            "leave": lambda: (isinstance(sender, Player) and (self.giant.hunt.leave(sender) or self.arcade.leave(sender))) or self.buildcontest.leave(sender) or self.bedwars.leave(sender) or self.pvp.leave_command(sender) or self.dungeons.leave_command(sender),
            "pvp": lambda: self.pvp.command(sender, args),
            "raid": lambda: self.raids.command(sender, args),
            "dungeon": lambda: self.dungeons.command(sender, args),
            "duel": lambda: self.pvp.duel_command(sender, args),
            "trade": lambda: self.trades.command(sender),
            "business": lambda: self.business.command(sender, args),
            "bank": lambda: self.bank.command(sender, args),
            "phone": lambda: self.phone.command(sender, args),
            "gps": lambda: self.gps.command(sender, args),
            "street": lambda: self.streets.command(sender, args),
            "editor": lambda: self.editor.command(sender, args),
            "chatfilter": lambda: self.chatfilter.command(sender, args),
            "announcement": lambda: self.announcements.command(sender, args),
            "report": lambda: self.moderation.report_command(sender, args),
            "shift": lambda: self.shifts.command(sender, args),
            "whois": lambda: self.cards.command(sender, args),
            "warp": lambda: self.warps.warp(sender, args),
            "setwarp": lambda: self.warps.set_warp(sender, args),
            "delwarp": lambda: self.warps.del_warp(sender, args),
            "goal": lambda: self.goals.show(sender),
            "dm": lambda: self.dms.command(sender, args),
            "tc": lambda: self.teams.command(sender, args),
            "town": lambda: self.towns.command(sender, args),
            "paper": lambda: self.newspaper.command(sender, args),
            "restaurant": lambda: self.restaurants.command(sender, args),
            "hotel": lambda: self.hotels.command(sender, args),
            "government": lambda: self.gov.command(sender, args),
            "farmers": lambda: self.restaurants.market(sender) if isinstance(sender, Player) else sender.send_message("Players only."),
            "events": lambda: self.playerevents.command(sender, args),
            "league": lambda: self.leagues.command(sender, args),
            "club": lambda: self.clubs.command(sender, args),
            "fishing": lambda: self.fishing.command(sender, args),
            "skills": lambda: self.skills.menu(sender) if isinstance(sender, Player) else sender.send_message("Players only."),
            "worldevent": lambda: self.worldevents.command(sender, args),
            "merchant": lambda: self.worldevents.merchant(sender) if isinstance(sender, Player) else sender.send_message("Players only."),
            "bounty": lambda: self.bounties.command(sender, args),
            "r": lambda: self.dms.reply(sender, args),
            "daily": lambda: self.progress.daily_menu(sender),
            "winter": lambda: self.winter.command(sender, args),
            "holiday": lambda: self.holidays.command(sender, args),
            "fashion": lambda: self.fashion.command(sender, args),
            "car": lambda: self.cars.command(sender, args),
            "police": lambda: self.police.command(sender, args),
            "court": lambda: self.police.court_command(sender, args),
            "school": lambda: self.school.command(sender, args),
            "dmv": lambda: self.cars.dmv_command(sender, args),
            "airport": lambda: self.airports.command(sender, args),
            "quests": lambda: self.progress.quests_menu(sender),
            "achievements": lambda: self.progress.achievements_menu(sender),
            "stats": lambda: self.progress.stats_command(sender, args),
            "leaderboard": lambda: self.leaderboards.menu(sender),
            "jobs": lambda: self.jobs.menu(sender),
            "cosmetics": lambda: self.cosmetics.menu(sender),
            "elevator": lambda: self.elevators.command(sender),
            "votecomputer": lambda: self.potm.command(sender),
            "ranktags": lambda: self.ranktags.command(sender, args),
            "crates": lambda: self.crates.admin_menu(sender),
            "givekey": lambda: self.crates.givekey_command(sender, args),
            "legend": lambda: self.legend.command(sender, args),
            "giant": lambda: self.giant.command(sender, args),
            "mod": lambda: self.moderation.panel(sender),
            "modban": lambda: self.moderation.ban_command(sender, args),
            "inspect": lambda: self.blocklog.toggle(sender),
            "rollback": lambda: self.blocklog.rollback_command(sender, args),
            "tpd": lambda: self.minigames.tpd_command(sender),
            "afk": lambda: self.afk.command(sender),
        }
        if name in simple:
            simple[name]()
            return True
        if name == "shopnpc":
            if args and str(args[0]).strip().lower() == "fix":
                self.npcs.fix(sender)  # put back missing NPCs near you
            else:
                self.npcs.create(sender)
            return True
        if command.name == "ranks":
            if not isinstance(sender, Player):
                sender.send_message("Open /ranks in game, or use galaxymc.us (Staff Tools > Ranks).")
                return True
            self.ranks.open_menu(sender)
            return True
        if command.name != "link":
            return False
        if not isinstance(sender, Player):
            sender.send_message("This command can only be used by players.")
            return True

        code = " ".join(args).strip()
        if not code:
            sender.send_message(f"{ColorFormat.YELLOW}Usage: /link <code>. Generate a code on galaxymc.us/community.")
            return True

        player_id = str(sender.unique_id)
        now = time.monotonic()
        if now - self._last_use.get(player_id, 0) < COOLDOWN_SECONDS:
            sender.send_message(f"{ColorFormat.YELLOW}Please wait a few seconds before trying again.")
            return True
        self._last_use[player_id] = now

        name = sender.name
        sender.send_message(f"{ColorFormat.GRAY}Verifying your code...")
        body = {"code": code, "uuid": player_id, "name": name, "bedrock": True, "xuid": sender.xuid}
        threading.Thread(target=self._link, args=(body, sender.unique_id), daemon=True).start()
        return True

    def _link(self, body, unique_id):
        try:
            status, data = self._request("/api/plugin/link", body)
            ok = bool(data.get("ok"))
            message = data.get("message") or data.get("error") or "Unknown reply from the website."
            if status != 200:
                self.logger.warning(f"Link failed ({status}): {message}")
        except Exception as e:
            ok = False
            message = "The website could not be reached. Please try again shortly."
            self.logger.warning(f"Could not reach the website: {e}")

        color = ColorFormat.GREEN if ok else ColorFormat.RED

        def reply():
            player = self.server.get_player(unique_id)
            if player is not None:
                player.send_message(color + message)

        # Talk to the player from the main server thread.
        self.server.scheduler.run_task(self, reply)
