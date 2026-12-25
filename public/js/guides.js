// Guides: the GalaxySMP wiki. One guide per feature, written once and kept here so it stays up to date:
// when a feature changes, change its guide in the same update. Shown in the Help Center (Community > #Support),
// searchable together with the staff's answers, and linkable as /community#support/guide-<id>.
// Body text uses the community formatting (markdown.js): ## headings, - lists, **bold**.

export const GROUPS = ["Getting started", "Money and business", "Homes and towns", "City life", "Fun and events", "Website and community"];

export const GUIDES = [
  // ---------- Getting started ----------
  { id: "joining", group: "Getting started", icon: "rocket", title: "Joining GalaxySMP",
    summary: "Connect from any Bedrock device and link your account.",
    keywords: "join connect address port ip xbox playstation switch phone link account code",
    body: `GalaxySMP is a Minecraft **Bedrock** server: phones, tablets, Windows, Xbox, PlayStation and Switch can all play.

## Connect
- Open Minecraft, go to **Play > Servers > Add Server**.
- Type the address and port from the **How to Join** page, then join.
- Consoles: the How to Join page shows the extra steps for your console.

## Link your account
- Sign in on the website with your Minecraft name, then get your code in **Account**.
- In game, type **/link** with the code. Your money, town, work and rank now show on the website.

## First steps
- Your first join starts **First Steps**: a short guide to an ID, a job, a bank account and a home. See the **First Steps for new players** guide.
- **/guide** shows the rules and every command.
- **Search** on your phone (the last slot of your hotbar) finds any feature: type a word like bank, car or job.
- **/daily** gives you a reward each day, and **Quests** (in Search) has 3 new quests every day.
- Need help? **/support** in game, or open a ticket in #Support.` },
  { id: "first-steps", group: "Getting started", icon: "sparkles", title: "First Steps for new players",
    summary: "Your first day: an ID, a job, a bank account and a home.",
    keywords: "first steps new player start begin tutorial guide onboarding id job bank account home plot apartment phone help",
    body: `The first time you join, you get a **phone** and a short guide called **First Steps**. It takes you from joining to a life in the city.

## The four steps
- **Get your ID** at the DMV. It costs $25.
- **Start your first job.** Your first job is free and comes with the tools it needs. The step is done when you earn your first pay.
- **Open your bank account.** Link your website account, then deposit any amount.
- **Find a home.** Claim a free plot or an apartment, or save a spot in the wild as your home.

You can do them in any order, and skip any of them.

## Finding your way
- A bar at the top of the screen shows your next step.
- **First Steps** is the first app on your phone while you're working on it. It's also in Search and the Help menu.
- When a step is at a place, tap **Take me to...** and GPS shows the way.

## Rewards
New players earn **$50 for each step** and **$250** more for doing all four. If you joined before First Steps existed you can still open it from the Help menu, without the rewards.

## For staff
Give an NPC the **First Steps** action to make a guide at spawn. The steps use your DMV clerk, ATMs, bank counters and free plots when they exist. Without a DMV clerk or an ATM, players get the ID or open the bank right on the page.` },
  { id: "rules", group: "Getting started", icon: "shield", title: "Rules and staying safe",
    summary: "Be kind, play fair and keep personal details private.",
    keywords: "rules ban mute report safety grief cheat swear personal information appeal",
    body: `The full rules are on the **Rules** page. The short version:

- **Be kind.** No bullying, hate or swearing. Keep chat friendly for younger players.
- **Play fair.** No griefing, cheating, hacked clients or scams. Report bugs instead of using them.
- **Stay safe.** Never share your real name, age, school, address or passwords. Staff will never ask for your password.
- **Report problems** with **/report** in game, or in #Support. Staff get an alert right away.

## Bans and mutes
If you think a ban or mute was a mistake, send an appeal from the **Ban appeals** page. Staff read every appeal.` },
  { id: "commands", group: "Getting started", icon: "slash", title: "Everyday commands",
    summary: "Homes, teleports, spawn and the other commands you'll use most.",
    keywords: "commands home sethome tpa teleport spawn back homes",
    body: `## Getting around
- **/spawn**: back to spawn.
- **/sethome** and **/home**: save a spot and go back to it. **Servers, Homes & Warps** in the GalaxySMP Menu lists them. More homes come with Galaxy+ and Pro+.
- **/tpa <player>**: ask to teleport to a friend. **/tpahere** asks them to come to you. **/tpaccept** or **/tpdeny** to answer.
- **/back**: return to where you died or last teleported from.

## Handy ones
- **/profile <player>**: anyone's profile, online or not.
- **Stats** and **Achievements** (in Search): your progress.
- **/map**: a map item that shows the area around you.

The Help Center below has the full list under **All commands**.` },

  { id: "search", group: "Getting started", icon: "compass", title: "Search: find anything",
    summary: "Find any feature from your phone or the GalaxySMP Menu, without typing commands.",
    keywords: "search find menu compass phone feature commands where how open",
    body: `You don't need to remember commands. **Search** finds any feature and opens it.

## Where it is
- **Phone:** the first app on the home screen. Your phone is in the last slot of your hotbar.
- **GalaxySMP Menu:** the **Main Menu** app on your phone (or type **/menu**), then tap **Search**.
- **Help menu:** **/guide** has a Search button too.

## How to use it
- Tap **Search** and type a word, like **bank**, **car**, **job**, **fish** or **home**. Tap a result to open it.
- Or browse the groups: Getting around, Money and work, City life, Friends and fun, You, and Help.
- Things that need a name or amount, like paying a player or sending a message, ask for it in a short form.

## Fewer commands
Some commands are now only in Search and the menus: your homes list, quests, achievements, stats, skills, cosmetics, your membership, the server goal and the richest players. Everything works the same. You just open it from Search instead of typing it.` },

  // ---------- Money and business ----------
  { id: "money", group: "Money and business", icon: "coins", title: "Money, jobs and selling",
    summary: "Earn money from jobs, quests, the shop and the Auction House.",
    keywords: "money earn jobs sell shop auction ah trade trades swap gift offer pay baltop daily quests cash fisher pilot shop demand limit skills levels rest bonus teamwork bounty bounties world event merchant boom crash frenzy",
    body: `## Earning
- **/jobs**: pick a job (Miner, Lumberjack, Farmer, Hunter, Digger, Builder, Fisher, or Pilot with a Pilot license) and get paid while you play. Each job pays up to **$300 a day**.
- **/daily** and **Quests** (in Search): daily rewards and three quests a day ($15, $35 and $75). The three quests always come from different parts of the server, like fishing, a restaurant dish, a drive or a dungeon.
- **/sell**: sell items to the server shop. **/shop** buys and sells by category.
- **Shop demand:** the server shop pays full price for your first **$400** of sales each day, half price up to $1,500, then a fifth. **/sell** shows where you are. Selling to players (shop chests, the Auction House, the Farmers Market) is never limited.
- **/ah**: the Auction House. **/ah sell <price>** lists the item in your hand for 48 hours.
- **Trades** (Community > #Marketplace > Trades, or **Trade** on a player's profile): offer another player an item, money or both, and ask for money, an item (like 16 diamonds) or both back. Leave the ask empty to give a gift. It's held safely until they accept (website or **/trade** in game), decline, or 24 hours pass. To pay with items they must be online with them in their inventory.

- **Teamwork:** work near another player with the same job for **+25%** pay.
- **/bounty**: players post what items they need and a reward. Hand the items over and you're paid at once; the items reach them by post. Post your own bounty from the same menu.

## Spreading your time
No single activity is the best way to earn. Jobs, PvP and the Shop each top out every day, so a mix of a job, your quests, a minigame, fishing and your business earns the most.

## What things cost
Prices follow one scale: an hour of mixed play earns about **$250**, and a week of playing an hour a day about **$2,000**.
- **Everyday** (minutes): food, fuel, flight tickets.
- **About an hour**: a crate key ($250), a School course ($250 to $500), a driver's license ($150).
- **A few days**: a Golf Cart ($1,000), a plot upgrade ($1,000), business licenses ($300 to $1,500).
- **About a week**: a Sedan ($2,500), a factory ($2,500).
- **A month or more**: a Sports Car ($8,000), an elytra ($30,000), a beacon ($20,000).

## Skills
**Skills** (in Search) shows five skills that grow from what you do, whatever your job: **Mining** (Haste from level 10), **Farming** (a chance of an extra crop), **Cooking** (food fills more), **Driving** (less fuel) and **Fishing** (a chance of a bonus fish). Levels go from 1 to 20.

## Rest bonus
Back after 3 or more days away? Your first hour pays **+50%** job pay (on top of the daily limit) and **double skill XP**.

## World events
Every few hours something happens for a while: a **Traveling Merchant** (**/merchant**) with rare items below Shop prices, a **market boom** or **crash** for one Shop category, a **fishing frenzy**, a **gold rush** for Miners and Diggers, or **double XP** for one skill. **/worldevent** shows what's on.

## Paying people
- **/pay <player> <amount>** sends money. You can type 2.5k for $2,500.
- **/money** shows your cash, and **Richest players** in Search shows the top.

Cash is what you carry in game. Your bank account is separate: see the **Galaxy Bank** guide.` },
  { id: "bank", group: "Money and business", icon: "bank", title: "Galaxy Bank, cards and credit",
    summary: "Checking and savings, debit and credit cards, loans and your credit score.",
    keywords: "bank checking savings card debit credit loan credit score atm deposit withdraw galaxy card statement interest",
    body: `Banking lives in **#Bank** on the website, the Galaxy Bank app and **/bank** in game.

## Accounts
- **Checking** is for everyday money. **Savings** earns interest each week.
- Move cash in and out at an **ATM** or **Bank Counter** in game, or with /bank where there are none yet.
- Higher ranks can deposit more at once.

## Cards
- Banks offer debit, credit, prepaid and business cards. Get one in **#Bank > Cards**, where you can filter by card type and by bank.
- When you buy something in game, your cards pay before your cash.
- Tap or drag a big card to flip it and see its back.
- Run a bank? In **Manage > Card types**, **Change many at once** copies one part of a design (for example the back) onto several card types. You see every card before and after, and can undo it.
- Credit cards send a statement every week. Pay it on time to avoid fees and grow your score.
- A bank can stop one of its cards for everyone. Money loaded on it comes back to your checking. If you still owe on it, it stops working and closes once you pay it off.

## Credit score
Your score goes from 300 to 850. It grows with account age, savings, active banking and paying cards and loans on time. A better score means bigger loans and better cards.

You get a **Bank alert** in the bell for money in and out, statements and missed payments.` },
  { id: "mortgages", group: "Money and business", icon: "homes", title: "Loans and mortgages",
    summary: "Borrow to buy a plot or apartment and pay it back weekly.",
    keywords: "loan mortgage borrow plot apartment down payment weekly repossess",
    body: `## Loans
Ask your bank for a loan in **#Bank > Credit**. How much you can borrow depends on your credit score. You need an **ID** first: get one at the DMV in game.

## Mortgages
- Buy a plot or apartment with a mortgage from the for-sale menu in game (**/plot buy** or the plot's sign).
- You pay a **down payment** first. A better credit score means a smaller one.
- The rest is paid back **every week** from checking, then savings.
- Missing a week costs a late fee. Missing three weeks means the bank takes the plot back and sells it.

A plot with a mortgage can't be sold or rented out until it's paid off. See your mortgages in **#Bank > Credit**.` },
  { id: "business", group: "Money and business", icon: "briefcase", title: "Running a business",
    summary: "Start a company, hire a team, sell shares and pay wages.",
    keywords: "business company start hire employee wages shares stock founder cofounder galaxy business biz register cashier",
    body: `Galaxy Business is on the website (**#Business** and the Galaxy Business app) and in game with **/business**.

## Start a company
- Pick what kind it is. A **sole proprietorship** ($100) starts right away and stays small. An **LLC** ($500) and a **corporation** ($2,000) need the government's approval first. See **Company kinds, reports and taxes**.
- Choose its name, industry and look. You need an **ID** from the DMV.
- Pick a **bank** for it. Companies need a bank account to sell anything.

## Your team
- Hire employees with a job title (Cashier, Stocker, Chef, Waiter and more) and a daily wage.
- Give people a **role** in the **Team** tab of Galaxy Business so they can help run the company: Assistant Manager, Human Resources, Customer Service, Warehouse Manager, Mall Manager and more.
- Need something else? The Founder can **Make a role**: name it and tick what it can do. Payroll and paying bills always stay with the Founder.
- Payday is automatic every day from the company account.
- Post openings so players can apply with **Find a job**.

## Selling
- Link a **Cash Register** in your plot to the company. Cashiers bill customers from the plot's shop chests.
- Sell to other companies with invoices and wholesale.
- A company in the **Construction** industry can take build jobs from players and other companies. See **Build jobs and construction companies**.
- A corporation can sell shares on the **stock exchange** to raise money.` },
  { id: "store-shopping", group: "Money and business", icon: "briefcase", title: "Shopping baskets and anti-theft alarms",
    summary: "Fill a basket from the shelves, pay at the register, and stop shoplifters.",
    keywords: "basket shopping cart checkout register shelf shop chest alarm anti theft shoplifting security store",
    body: `In any store that has a **Cash Register**, you can shop with a basket.

## Shopping
- Tap a shop chest and pick **Add to basket**. Nothing is charged yet.
- Tap a **Shopping Basket** block to see your basket and remove things.
- Pay for everything at once at the **Cash Register**: tap it and pick **Pay for your basket**, or ask a cashier to ring it up. You get a paper receipt.
- If you leave the store without paying, everything goes back on the shelves.

## Anti-Theft Alarm
- Craft it from 3 iron ingots, 2 redstone and a note block.
- Put it on the wall above your store's door and tap it to turn it on. Tap again to turn it off.
- When someone walks out under it with an unpaid basket, it beeps and flashes red, the items go back on the shelves, and you get a message.
- Only the store owner can turn it on or take it down.` },
  { id: "company-kinds", group: "Money and business", icon: "briefcase", title: "Company kinds, reports and taxes",
    summary: "Sole proprietorship, LLC or corporation, what they cost and what they file.",
    keywords: "llc corporation sole proprietorship filing fee formation register registry report income tax return late fee suspended sales stopped convert",
    body: `Every company is registered with the government. See yours in the **Government app** (gov.galaxymc.us) under **Companies**, or in game with **/government > My companies**.

## The three kinds
- **Sole proprietorship**, $100: just you. It starts right away. Up to 2 employees, 5 products and 1 open job. No Co-Founders, shares, factories, wholesale, franchises or business loans.
- **LLC**, $500: everything your plan allows, with Co-Founders and members you invite. Its shares aren't sold to the public. The government approves it first.
- **Corporation**, $2,000: everything an LLC can do, and it can sell shares to anyone on the stock market. The government approves it first.

While you wait for an answer your money is held. You get all of it back if they say no or if you withdraw. The **Founder** can change the kind later under **Change what kind it is**.

## Every 30 days
- **Company report**: confirms who runs the company and what it does. It's filled in already. $25 for a sole proprietorship, $75 for an LLC and $250 for a corporation.
- **Income tax return**: filled in from the company's account. You check it and file it. The first $1,000 of profit is tax free, then it's 5%. No profit means nothing to pay.
- You can file up to 10 days early. You get a reminder when it's time.

## Filing late
- One week late: a late fee of 25% (at least $10).
- Two weeks late: the company **can't sell** until it files. It opens again right away when you do.

## Looking a company up
Anyone can search public companies by name, code, number or founder in the Government app, and see if they're in good standing.` },
  { id: "logos-and-signs", group: "Money and business", icon: "image", title: "Logos and logo signs",
    summary: "Make a logo for your business and put it on banners and signs of any size.",
    keywords: "logo maker brand branding design picture image banner sign hanging logo sign logo banner business storefront pixel draw icon font color",
    body: `## Make a logo
Open **Galaxy Business > Companies > your company > Logo and brand**, or **Settings > Logo maker**.
- **Ideas** shows ready-made logos for your name. Tap one, then change anything. **Show me more** can keep your icon, colors or letters.
- **Words, Icon, Layout, Colors and Background** each change one part: 18 fonts, over 300 icons you can search, round seals, ribbons and crests, 3D letters, patterns and borders.
- **Draw your own** (under Icon) lets you make a pixel icon, 16 x 16 or 32 x 32.
- **Upload a picture** can take away a plain background and cut off empty edges.
- See your logo on a wall, hanging, or small before you save. **Undo** takes back any step.
- **Save** keeps it in your designs (up to 40). Founders and Co-Founders can set one as the company's logo, and it then shows on the company page and its invoices.

## Put it up in game
There are three: the **Logo Sign**, the **Logo Banner** and the **Hanging Logo Sign**. Buy them in **/business > Logo signs**, or craft them.
1. Place it where the **top right corner** should be, as you look at the wall. The Hanging Logo Sign goes under a ceiling or in the open, and shows its picture on both sides. If you place a sign on the ground, it moves up to fit the size you pick.
2. Choose the size in blocks, up to **6 high by 10 long**.
3. Choose the picture: a company logo, one of your designs or a photo from your phone. It is scaled to fit, and empty space around a logo is trimmed. Signs get a metal frame, and banners hang from a wooden rod.

## Change it later
Tap the sign to change its picture, size or look (whole picture or fill, background, lit up), or to take it down and get the item back. Only you and staff can change or break your signs. You can have up to 40.` },
  { id: "biz-app", group: "Money and business", icon: "briefcase", title: "The Galaxy Business app",
    summary: "Your professional profile, network, jobs and companies on biz.galaxymc.us.",
    keywords: "galaxy business biz app profile headline network follow post feed jobs apply companies linkedin open to work experience endorse endorsement recommendation who viewed analytics repost reaction celebrate hq manage hiring",
    body: `**biz.galaxymc.us** is GalaxySMP's professional network. Sign in with Galaxy ID (the same account as the website).

## Home
- **Start a post** to share news, a sale or something you built, with up to 6 photos. You can post about a company you run.
- **React** to posts: tap **Like**, or rest on it (press and hold on a phone, or tap the small arrow) to pick **Celebrate**, **Support**, **Love**, **Insightful** or **Funny**. Tap the reaction count to see who reacted.
- **Repost** shares a post with your followers, with your own thoughts or without. You can also comment and share a link.
- Switch the feed between **Following**, **Recent** and **Top**.

## Your profile
- Tap **Me**, then **View my profile**. Use **Edit profile** for your headline, About, skills and location, and turn on **Open to work** so companies can see you're looking.
- Your **profile picture and banner are your GalaxySMP ones**: change them on galaxymc.us in **Account > Profile** and Biz updates too. If your About is empty, your GalaxySMP bio shows.
- **Experience** fills in by itself from the companies you founded, co-founded or work at. Founders with open jobs get a **#Hiring** badge.
- **Skills**: other people can tap **+ Endorse** on your skills. **Recommendations**: people can write a few lines about working with you. You can hide any recommendation from your profile.
- **Analytics** (only you see it): profile views, post impressions and **who viewed your profile**. Turn on **Browse privately** to keep your name off other people's lists.
- On someone else's profile, **Message** opens a direct message on galaxymc.us.
- Run a company with an open job? **Invite to apply** on someone's profile sends them that job (once per job and person).

## My Network
- Search people by name, headline or skill, and follow them to see their posts.
- **Following**, **Followers** and **Companies** show who you follow and who follows you. **Business partners** is for company to company deals.

## Jobs
- Every open job is listed with its wage. Pick one to see it next to the list, then tap **Apply** (or **Easy apply** when there are no questions). **Easy apply only** filters the list.
- To hire, open your company in **Companies**, then **Team > Jobs**.

## Companies
- All your companies are in one place, with a count of what needs you in each. **Open HQ** opens the company's HQ; **Page** opens the public company page.
- **My business** at the top of Companies adds up all the companies you run (sales, money owed, payroll, team and who's online) and lists everything that needs you, in every company, in one place.
- The **HQ** shows sales for the last 30 days, money owed to you, payroll, team and followers, then **Needs you** (payday, job applications, new orders, bills to pay, licenses running out, overdue tasks), **Quick actions**, a **setup checklist**, your team (who's online) and recent activity.
- **Team board** in the HQ shows the team's announcements (pinned first, and you can **Acknowledge** right there), who works today and your next shift. Post announcements in **Tools > Announcements**, and set shifts in **Team > Schedule**.
- **Books** (Tools > Books) is for costs and income that happened outside Galaxy Business, like supplies or rent. Tick **Repeat every month** for rent and other regular costs. Set a monthly **budget** per category: the HQ tells you when one goes over. Books entries count in the HQ money chart and in **Profit and loss**, so you see your real profit.
- **Store > Customers** lists everyone who bought from your store: their orders, how much they spent and when they last came. Filter for **Regulars**, **New** customers and people who **haven't been back**, and **Send a coupon** that only that customer can use, once (one a week per customer).
- **While you were away** at the top of the HQ shows what happened since you last looked: store orders, invoices paid, what your factories made, wholesale sales, applications, reviews and followers.
- In **Goods**, tick **Keep making this** when you start a factory order: it starts again by itself each time it finishes, while the warehouse has the materials, and you get a notification if it stops.
- **Buy orders** (Goods > Your buy orders) ask other companies for goods at your price. The money is held from your company's bank account so sellers are always paid, and what isn't bought comes back when you close it. Use **Sell to buy orders** to sell your own warehouse goods into other companies' orders.
- **Automations** in the HQ (Founders and Co-Founders) keeps the things a company does by itself in one place: automatic payday (Founder only), invoice reminders (companies that haven't paid get a reminder every few days, 3 at most), bills that pay themselves and low stock alerts.
- **Money, last 8 weeks** in the HQ shows money in (paid invoices) and money out (bills and payroll) each week, and this week against last week.
- The main tabs sit along the top. **All tools** (at the end of the tabs) lists every tool, grouped: Run the business, People, Money and Growth.
- Follow a company from its page to see its posts in your feed.

## On the website
- **Community > #Business** sends you to the app (**Take me there**). In the installed GalaxySMP app it shows **Get it**, so you can add Galaxy Business to your home screen too.

## Light and dark mode
- The app follows your device: light during the day and dark at night if your phone or computer switches by itself.
- To keep one look, tap **Me > Appearance** to choose **Automatic**, **Light** or **Dark**.
- The **Me** menu (your picture, top right) is grouped: your profile, then Business (companies, shares, partners, logo maker, purchases), Account (notifications, plans, settings) and This app.

## Plans and add-ons
- **BIZ+** and **BIZ Pro+** come with Galaxy+ and Galaxy Pro+.
- **BIZ Studio** and **BIZ Creator** are bought in the **Store** (Shop > Business plans), for 30 days or a year. Buying again adds time.
- Add-ons: extra **company slots** are in the Store (Shop > Company slots) and are yours to keep.` },
  { id: "build-jobs", group: "Money and business", icon: "homes", title: "Build jobs and construction companies",
    summary: "Hire a company to build something for you and pay stage by stage, or run a construction company.",
    keywords: "construction company build job builder contractor house hire plan budget stage crew plot permit pay",
    body: `Want a house, a shop or a park built? Post it as a **build job** and a construction company does the work. Find it in the Galaxy Business app under **Jobs > Build jobs**, or in game with **/business** > **Build jobs**.

## Get something built
- Post what you want with your **budget**, how long it may take and where it goes. For your plot in game, stand in the plot when you post. Posting is free.
- Construction companies send you **plans** with a price, a number of days and up to 6 stages. Ask for changes, turn a plan down, or approve one.
- When you approve a plan, the whole price leaves your bank account and the **bank holds it**. Each stage is paid to the company when you approve it.
- Something missing? Tap **Needs more work** and say what. After the third time, staff decide.
- A finished stage pays by itself if you don't answer within **5 days**.

## The crew on your plot
- While the job runs, the company's team can place and break blocks on that plot. They're out again as soon as the job ends.
- They can't open or break your chests, fridges or item frames, and they can't place hoppers or pistons. They can use containers they put down themselves.
- A locked door stays locked for them, so unlock it if they need to get in.
- On a town's shared plot in a town that asks for **building permits**, the client's permit covers the crew too.

## Run a construction company
- Start a business with the industry **Construction** (or change it in your company's **Settings**), and give it a bank account.
- Open jobs are in the company's **Build jobs** tab. Plans and stages are handled by the Founder and Co-Founders, and every employee can build.
- Finish the stages in order. The money goes into the company's bank account.
- Building in a **public place** needs a **Construction permit** from the government before the first stage can be finished. See **Licenses and permits**.

## If it goes wrong
- Out of time? The client can give more time, or end the job and get back everything that isn't paid yet.
- The company can leave a job. It keeps what was paid, and the rest goes back to the client.
- Either side can **report a problem**. Staff then decide who gets the money for that stage.` },
  { id: "industry", group: "Money and business", icon: "scroll", title: "Licenses and permits",
    summary: "Business licenses, street vendor and event permits, and how approval works.",
    keywords: "license permit vendor popup market fireworks filming construction demolition show hotel mall street event government approve deny factory warehouse wholesale franchise branch",
    body: `Some businesses need a **license** from the government, and some activities need a **permit**.

## Licenses
- Apply from your company's **Licenses** tab. The fee is held until the owner approves it, and you get it back if the answer is no.
- With a Business licensing agency, the fees go to it. See **Government, laws and petitions**.
- A license lasts 30 days. Ask to renew it in the last 10 days: renewals need approval too.
- Your company's **HQ** has a management card for its **industry** (mall, restaurant, hotel, factory and more). If that industry needs a license, the card stays locked until it's approved.
- A mall needs a **Mall** license. A hotel needs a **Hotel** license before guests can check in: see **Hotels**. There is also one for entertainment, such as arcades and theaters.

## Permits
- **Street vendor**, **Pop-up store** and **Market day** permits let the Founder and Co-Founders set up a Cash Register in a public area.
- There are also permits for events, live shows, fireworks, filming, construction, demolition, street closures and advertising. Pick the dates and the place when you apply.
- If a permit is denied, you get the fee back.
- A construction company needs a **Construction** permit to build in a public place. See **Build jobs and construction companies**.

## Answers
You get a **Licenses & permits** notification in the bell as soon as the government says yes or no.` },
  { id: "malls", group: "Money and business", icon: "briefcase", title: "Running a mall",
    summary: "Stores, weekly rent, applications, requests and announcements for malls.",
    keywords: "mall store unit rent lease tenant landlord application announcement repair request floor directory shopping",
    body: `Set your company's industry to **Mall** in **Settings**, then apply for a **Mall license**. The **Mall** tab stays locked until the owner approves it.

## Buildings and levels
- Add each **building** (B1, B2 and so on) and how many levels it has. Pick a building to see its stores, level by level.
- Tap a level to fold it up, or use the search box to find a store or a company in any building.

## Set up your stores
- **Add stores** adds one store, a whole row, or the same number on **every level** at once. Stores get numbers by themselves: B2-301 is the first store on level 3 of B2.
- **Change free stores** sets the rent, size or kind for every free store on a level, or in the whole building.
- A store can be for rent, run by the mall itself, given to a player without a company, or closed.
- Your company page shows a **store directory** with every building and level.

## Rent stores out
- Companies can **apply** on your company page, or you can **offer** a store to one. A private company isn't listed, so use offers or make it public in **Settings**.
- You need a **bank account** for the rent. If your license runs out, stores you already have carry on, but you can't change stores or sign new ones until it's renewed.
- The first week is paid when the store is signed. After that, rent is taken from the store's bank account every week.
- If an account is short, the rent stays owed and is tried again. You can also collect it, send a reminder or forgive it.
- A new rent starts after at least 7 days of notice. If you end a lease early, the unused days are paid back.

## Every day
- Stores send **requests**, such as a repair or cleaning. Answer them in the Mall tab.
- **Announcements** notify everyone who runs a store in your mall.
- Give your team the **Mall Manager**, **Leasing Agent** or **Mall Operations** role to share the work.

## If you rent a store
Find your stores, rent and requests in your own company's **Locations** tab.` },
  { id: "exchange", group: "Money and business", icon: "activity", title: "The stock exchange",
    summary: "Buy and sell shares of player companies.",
    keywords: "stocks shares exchange buy sell order bid ask dividend invest trading tax",
    body: `- Open a company in **#Business** and use its **exchange** to buy or sell shares.
- Place a **bid** (what you'll pay) or an **ask** (what you'll sell for). A trade happens when they meet.
- Money for bids comes from your bank checking and is held until the offer fills or ends.
- Each trade pays a small trading tax to the government.
- Shareholders can get **profit sharing** when a company shares its profits.` },

  // ---------- Homes and towns ----------
  { id: "plots", group: "Homes and towns", icon: "homes", title: "Plots and apartments",
    summary: "Claim land, add builders, upgrade, sell or rent.",
    keywords: "plot claim shovel apartment roommate builder upgrade sell rent unclaim shop plot moving move boxes pack unpack furniture truck",
    body: `## Plots
- **/plot shovel** gives you a Plot Claiming Shovel. Use it to claim your land.
- **/plot** opens the Plot Manager: add builders, highlight the edges, teleport, unclaim.
- **/plot upgrade** makes it wider, longer or taller. **/plot sell** and **/plot rent** list it for others.
- Shop plots in the Shop District hold shop chests for selling.

## Apartments
- An apartment is your own floors inside a building. Other players can live above or below you.
- Some apartments have daily rent from the server. Pay ahead, or it's freed after a few days unpaid.
- Add up to 3 **roommates** who can build and share the rent.

## Moving day
- Open **/plot** > **Moving day** and stand in a room of your home. **Pack up this room** puts the furniture near you into moving boxes, 8 pieces a box. A fridge's food goes in the box with it.
- Park a vehicle next to the boxes and tap **Load**. Each box takes one stack of cargo space: a Pickup holds 9 boxes, a Box Truck 27 and a Semi Truck 54.
- Drive to your new home, stand inside it and tap **Unload here**, then **Unpack**. The furniture goes back to your inventory.
- If your inventory is full, the rest stays in the box until you make room. Nothing is lost.

Plot photos you add show on the Server Map and in the **Gallery**.` },
  { id: "towns", group: "Homes and towns", icon: "castle", title: "Towns",
    summary: "Join or start a town, elect a mayor and vote on town laws.",
    keywords: "town mayor citizen official election vote treasury level warp utilities power water law curfew building permit",
    body: `Towns live in **#Town Chat** on the website and **/town** in game.

## Joining
- Browse towns in #Town Chat. Ask to join, or accept a mayor's invite. You can be in one town at a time.
- Citizens and officials can post in their town's chat. Everyone can read it.

## The town government
- **Mayors** are elected. Citizens can run, then everyone votes.
- The **treasury** pays for town levels and utilities. Higher levels unlock a town warp, discounts and announcements.
- **Power and water** are billed daily for shared town plots ($8 and $5 a plot, less at higher levels). Unpaid bills cut them off.
- Citizens vote on **town laws** like No PvP, Curfew and No fire.

## Building permits
Mayors can require building permits on shared plots. A permit needs both the mayor and staff to say yes.` },
  { id: "map", group: "Homes and towns", icon: "map", title: "The Server Map",
    summary: "See the world, towns, businesses and landmarks on the website.",
    keywords: "map live world places landmarks businesses towns visit",
    body: `- The **Map** page shows the world as it's built, updated by the server.
- Towns, businesses and landmarks are marked. Add up to 5 of your own places.
- Tap a place for details, and **Visit in game** to go there.
- Hover a plot to see who owns it and whether it's for sale.` },

  // ---------- City life ----------
  { id: "cars", group: "City life", icon: "compass", title: "Cars, the DMV and airports",
    summary: "Get a driver's license, buy a car or truck, fuel, insurance, deliveries and flights.",
    keywords: "car dealership dealer test drive used car truck box truck semi drive license dmv driving school fuel gas station insurance crash water tuning cargo freight delivery loading dock airport flight fare parking park meter garage pay station space ticket tow towed impound",
    body: `## Getting on the road
- Get an **ID** at the DMV desk ($25). It only shows your gamertag and a number. You also need it to start a company or get a loan. If you already had a license or a company, you have one.
- Take **Driving School** at the school (**/school**), then get your **driver's license** at the same desk.
- See your ID, license, plates and fines in the **Government app**: gov.galaxymc.us.
- Buy a car at the DMV: the Golf Cart is $1,000, the Sedan $2,500, the Pickup $3,000 and the Sports Car $8,000. Trucks: the Box Truck is $5,000 and the Semi Truck $10,000. A license is $150.
- **/car** brings it to you, puts it away, locks it and gives friends a key.

## Fuel, crashes and insurance
- Cars use fuel. Fill up at a gas station's Fuel Pump.
- Driving fast into a wall is a crash, and deep water floods the engine. Stopping near a wall on purpose is fine.
- After a crash, the car won't start until it's fixed at the DMV. **Insurance** pays for tows and repairs. Galaxy Insurance at the DMV costs 1.5% of the car's price a week (at least $15); banks and companies can sell their own plans.
- **Tuning Stations** add engine stages, special paints and horns.

## Car dealerships
- Anyone can open a dealership: buy a **Dealer Desk** at the DMV and place it in your showroom (your own plot). Tap it to name it and choose what you pay for used cars.
- Order new cars for your lot at 85% of the DMV price, then set each car's price. A lot holds 12 cars, and they don't count towards your own 3.
- Customers tap the desk to see the lot, take a free 2-minute **test drive** (a driver's license is needed), buy a car on the spot, or sell their own car to the dealership.
- Sales can go to your company's bank account.

## Parking
- **Find parking** in **/car** lists garages and meters near you, with GPS.
- At a **Parking Meter** or **Pay Station**, park, tap it, and pick your car and how long. You're told when your time is almost up. Some garages sell a 7-day pass.
- If you don't pay, or you park by a **No Parking sign** or block the way, police can write a ticket or tow your car. You get 5 minutes before an unpaid car can be ticketed.
- A **towed** car waits in the impound. Open **/police > Get your car back**, pay its tickets (or contest them in court), then pick it up at a Police Desk or the DMV.
- **Open a garage:** buy a Pay Station at the DMV ($1,000) and place it in your plot. Tap it to set your price, sell passes and paint parking spaces on the ground. You can have a car towed when it hasn't paid for 10 minutes.

## Deliveries and freight jobs
- Vehicles carry cargo: the Golf Cart 1 stack, the Sedan 3, the Pickup 9, the Box Truck 27 and the Semi Truck 54. The Sports Car has no room.
- A business buys a **Loading Dock** at the DMV and places it in its plot, like a factory, warehouse or store. Park by it and tap it to load goods from your company's warehouse or your inventory, unload, and collect deliveries into the warehouse.
- Founders and Co-Founders can post a **freight job**: goods from the warehouse, another dock to take them to, and the driver's pay.
- Any licensed driver finds jobs in **/car > Freight jobs**. GPS shows the way to the pickup and the delivery. You're paid when you deliver, and the goods must be driven there. A job that isn't finished in 48 hours goes back.

## Airports
At an airport, **/airport** shows the departures board. Pick a destination, pay the fare and fly.` },
  { id: "school", group: "City life", icon: "book", title: "School and job licenses",
    summary: "Short courses that unlock jobs like Police Officer, Judge and Pilot.",
    keywords: "school course test police academy fire academy law school flight school pilot driving school license",
    body: `Use **/school** near a School desk. Each course is a short lesson and a 5-question test (pass with 4).

- **Police Academy**: the Police license, needed to become a Police Officer or Chief.
- **Fire Academy**: the Firefighter certificate, needed to work shifts at the fire department.
- **Law School**: the Law degree, needed to become a Judge.
- **Flight School**: the Pilot license and the Pilot job (paid for gliding distance).
- **Driving School**: free, needed before your driver's license at the DMV.

You pay a course fee once. If you don't pass, try again after a few minutes.` },
  { id: "government", group: "City life", icon: "gavel", title: "Government, laws and petitions",
    summary: "The Government app, your ID, agencies like the DMV, laws, petitions and taxes.",
    keywords: "app id card records government agency dmv department president official law vote petition paper document permit license notice budget tax salary director",
    body: `The government has its own app: **gov.galaxymc.us**. Sign in with Galaxy ID. In game, use **/government** or the Government app on your phone.

## Home
- Type what you need in the search on the front page, like "license" or "property tax". The tiles under it show the most used services, and each one says how to do it.
- **For you** lists what you can do right now, like a report to file, a law to vote on or property tax to pay. You can pay property tax right there.
- The latest news and open government jobs are at the bottom. A colored strip on top of every page is a public alert.

## My ID
On Home you also see your ID, driver's license, cars, insurance and fines, just like they are in game. Get an ID at the DMV desk for $25. Only in-game details are kept: your gamertag and a number.

## Companies
Start a company, file its reports and taxes, see its certificate, and look companies up. See **Company kinds, reports and taxes**.

## Agencies and papers
- Each agency does one job, like the DMV, the police, the courts or public works. Open one to see its hours, office, notices and jobs.
- Under **Agencies**, type what you need, like "inspection" or "permit", to find the right paper.
- Ask for a paper with **Apply**. The form asks why you need it, and the fee is held until a person at the agency approves it, and you get it back if they say no.
- An approved paper has a number, like DMV-00012. Press **View the document** to see it with the government's seal, or print it. Anyone can type its number in **Verify a document** to see if it's real.

## Government jobs
- Open jobs are on Home and on each agency's page. Press **Apply for this job**, and the director answers you. In game, open the agency in **/government**.
- When you're hired, you can answer requests for that agency, and you're paid once a day from its account.

## Laws
- An official introduces a **bill** and players vote yes or no. It passes with more yes than no and at least 3 votes.
- A bill that passed goes to the **President**, who signs or vetoes it within 3 days. A veto comes with a reason everyone can read. If at least two thirds voted yes, it can't be vetoed. With no answer, it becomes law anyway.
- The President can also issue an **executive order**, which is in force right away without a vote.
- **Read the full text** shows any bill, law or order as an official paper.
- A law can carry a fine or jail time. Police pick the law when they write a fine.

## Petitions
Start a petition to ask for something, and other players can sign it. The government answers where everyone can read it. You can have one open at a time.

## Taxes and the budget
- The President can set a **sales tax** on what companies sell (0% unless they change it, 10% at most) and the property tax rate.
- **Budget** shows where the money comes from and every payment. It's in the Government app, not in the Bank. A town's mayor can ask there for money for a town project.

## Running it
- The server owner starts the government in the app under **Government**. Everything is filled in already, so one tap is enough. Before that you can change the name, which agencies open and which first laws you sign.
- The President opens more agencies, picks a **director** for each, and appoints officials with a title, powers and a salary. It's all in the **Desk**.
- **Introduce a bill** has ready-made laws to start from, and **Send an alert** puts a warning on top of every page for as long as you pick.
- The **Desk** lists everything that waits for an answer in one place: new companies, papers, business licenses, permits, bills to sign, job applications, town projects and petitions. **Look up** opens the player's record before you answer. Its other tabs show how each agency is doing, the officials, companies behind on filings, and everything that was done lately.
- **Desk > Officials** is also where the President changes the government's name and look, or makes someone else President.
- **Records** lets the DMV, the police and the courts look a player up. Part of a gamertag is enough. The DMV can suspend or give back a driver's license there, and the game follows within a minute.
- Directors answer applications, set the fees and hours and post notices. On their agency's **Team** tab they post jobs, hire people, set pay and run payday, by hand or automatically. Only the government sets a director's own pay. In game, stand at the office and use **/government** to set its location.
- What an agency collects (driver's licenses for the DMV, fines for the police, tickets for aviation) goes into its account. It pays its team from there, and the government can fund it from the budget.
- Staff can give an NPC the **Government** action with **/shopnpc**. Name it like an agency and it opens that agency.` },
  { id: "police", group: "City life", icon: "gavel", title: "Police and courts",
    summary: "Fines, jail, reporting crimes, court cases and rulings.",
    keywords: "police fine parking ticket tow impound jail bail wanted report crime court case judge ruling witness contest record",
    body: `## Police
- **Police Officers** can fine and jail players who break the law. Staff appoint them. When the government has laws, the officer picks which one was broken.
- **/police** lets you pay or contest a fine, report a crime, see the Wanted Board and your record.
- **Officers:** crouch and tap a parked car to write a parking ticket or tow it. **/police > Officer tools > Parked cars** lists the cars near you and what's wrong with them.
- Unpaid fines become overdue and can be taken from your money. Jail time only counts while you're online.

## Courts
- **/court** takes a player to court for a crime or money they owe you. Follow your cases there.
- Give your side at a **Witness Stand**. The judge calls both sides to the courthouse.
- The judge rules and can order a payment, a fine or jail time.

You get a **Police & court** notification in the bell when you're taken to court, called in, or a case is decided.` },
  { id: "fire", group: "City life", icon: "flame", title: "Fire department",
    summary: "Work as a firefighter, put out small fires and drive the Fire Truck.",
    keywords: "fire department firefighter hose hydrant truck extinguisher alarm station academy flames shift chief",
    body: `Fires on GalaxySMP are small and safe. They never spread, never burn blocks and never hurt anyone.

## Become a firefighter
- Pass the **Fire Academy** at the school ($250).
- Tap a **Gear Locker** at a fire station to start your shift. You get your uniform and a **Fire Hose**. Tap it again to end the shift.
- While you're on duty you get an alert and GPS directions when a fire starts, about every 10 minutes.

## Put out a fire
- Hold the hose, aim at the bottom of the flames and press use. Water needs a clear path.
- The hose needs a **Fire Hydrant** or a **Fire Truck** within 40 blocks. The truck's tank fills up again near a hydrant or the station.
- Each fire pays $20 plus $2 for every flame you put out, up to $300 a day. Practice fires don't pay.
- Crouch and use the hose to open your shift page: today's pay, the Fire Truck, and directions.

## The Fire Truck
- Call one from your shift page at the station. Firefighters on duty can drive it with a driver's license.
- If it crashes, it goes back to the station by itself and is fixed in a few minutes.

## Fire Alarms and extinguishers
- Fires only start in rooms with a **Fire Alarm**, and only while a firefighter is on duty. Craft one and put it on a wall if you'd like fires in your building.
- Tap your alarm to name the building or switch its fires off.
- Anyone can buy a **Fire Extinguisher** for $25 at a **Fire Desk**. It puts out the flames in front of you, once.

**Staff:** tap a Fire Desk and choose **Setup** to get the furniture, set the truck bay and choose how often fires start. **Team** is where you appoint a Fire Chief, who can start practice fires.` },
  { id: "uniforms", group: "City life", icon: "shield", title: "Work uniforms and shifts",
    summary: "Police, firefighters, chefs and cashiers wear a uniform while they're on shift.",
    keywords: "uniform shift work duty clock in out police firefighter chef cook cashier clothes armor outfit",
    body: `Some jobs come with a uniform you wear while you work.

## Who gets one
- **Police**: Police Officers and Chiefs.
- **Firefighter**: firefighters of the fire department.
- **Chef**: anyone a business hired with a job title that says Chef or Cook.
- **Cashier**: anyone a business hired with a job title that says Cashier.
- Founders and Co-Founders of a business can wear the chef and cashier uniforms.

## Start and end a shift
- Open **Search** in the GalaxySMP Menu and pick **Work shift**. Police can also use the **Police** menu.
- Pick your job. Whatever you're wearing goes into safekeeping, and the uniform goes on.
- The uniform stays in place during the shift, even if you die. It gives no armor protection.
- End your shift in the same place, and your own clothes or armor go straight back on.

## Your own things are safe
- If you leave the game or the server restarts during a shift, your shift ends and your clothes come back the next time you join.
- If something is already in an armor slot, the saved item goes into your inventory instead.
- If you're in a minigame like Bedwars, your clothes are kept with the rest of your things until the game ends.` },
  { id: "phones", group: "City life", icon: "phone", title: "Phones and the Camera",
    summary: "Everyone has a phone: an app for almost everything on the server.",
    keywords: "phone camera photo gallery notes delivery chat community biz bank app gps hotbar menu compass jobs cars homes plot shop mail friends quests pets events minigames news",
    body: `Everyone has a phone. It's free and always in the **last slot of your hotbar** (where the Menu compass used to be), and you keep it when you die. Hold it and use it (or type **/phone**) and it comes up on your screen like a real phone: the clock, your cash, and your apps as icons. Tap an app to open it. Tap the **X** or the bar at the bottom to put the phone away. On an iPad (or another screen that is close to square) it opens as an iPad instead: it almost fills the screen, and the app tabs are in a sidebar on the left.

Each app looks like its real app on the website: **Bank** has your balance card, round buttons for Deposit, Withdraw, Send and Cards, and tabs at the bottom (Home, Cards, Credit, Business, More). **Biz** opens on your companies, with quick buttons and tabs too. It looks the same when you open it with a command (for example **/bank** or **/business**). Its apps:

- **Search**: find any feature, like a car, jobs or homes.
- **Main Menu**: the GalaxySMP Menu, with servers, minigames and your settings.
- **Community**: read and write in the website's channels.
- **Biz** and **Bank**: your business and bank account.
- **Government**: agencies, laws, petitions and your papers.
- **Delivery**: order from shops that deliver.
- **GPS**: shows the way to an address, shop, street or your own places (see the **Streets, addresses and GPS** guide).
- **Camera**: take a photo of what you see. Keep it in your gallery, print it as a map item, or **share it to a channel**.
- **Notes**: your own notes.
- And an app for **Jobs**, **Cars**, **Homes**, **My Plot**, the **Shop**, **Mail**, **Friends**, **Quests**, **Pets**, **Events**, **Minigames**, **News** (the Galaxy Gazette), your **Profile** and **Help**. Staff also get a **Staff** app.

A phone you bought before is replaced by the one in your hotbar. Your photos and notes are still on it.

Only the phone opens the phone screen. Menus you open from a block, a person or a command (shops, elevators, registers and so on) open as normal menus with a **Close** button. Inside a phone app, tap **Phone home** to go back to your home screen. If an app needs your website account, it shows a **Link my account** button. If the website is busy, tap **Try again**.

Shared Camera photos appear on the website in **#Builds > Gallery > Camera**.` },
  { id: "editor", group: "City life", icon: "map", title: "The Editor (admins)",
    summary: "Fill, copy, move and undo lots of blocks with taps and menus.",
    keywords: "editor world edit worldedit axiom wand fill replace clear copy paste move repeat stack undo redo flat level road build admin saved builds",
    body: `Only admins can use the Editor. To let someone else use it, add **/editor** to their rank's commands in **/ranks**.

## Pick an area
- Type **/editor**. You get the **Editor Wand**.
- Tap one corner, then the opposite corner. The menu opens by itself, and an outline shows the area.
- **Change the selection** makes it taller, deeper or wider. Flying? **Put a corner where I stand** works in the air.
- Tap the air with the wand, or type **/editor**, to open the menu again.

## What you can do
- **Fill** with any block: everything, only the empty spots, the floor, the walls or a hollow room.
- **Replace** one block with another. Stairs and logs keep the way they face.
- **Clear** takes everything away.
- **Copy**, then tap where it should go. Turn it, nudge it, and press **Put it here**.
- **Move or repeat** shifts the area, or makes a row of copies (handy for fences and pillars).
- **Make it flat** levels the land at your first corner's height. Buildings stay.
- **Build a road here** runs a road from your first corner to your second. Street signs, traffic lights and street lights are under **Roads and streets**.
- **Save it for later** keeps a copy by name under **Saved builds**, so you can put it down anywhere.

## Undo
- **Undo** and **Redo** are in the menu. **/editor undo** is the quick way. Your last 30 changes are kept, also after a restart.
- Roads have their own undo: **Roads and streets > Take away a road**.

## What it leaves alone
- Other players' plots, chests and other containers, signs, furniture, street lights, elevators, crates and minigame arenas never change. The Editor tells you how many blocks it left alone.
- Protected areas, like spawn, can be changed by server operators.
- One change can be up to 128 blocks long and wide, and 150,000 blocks in all. Big changes ask first.` },
  { id: "streets", group: "City life", icon: "map", title: "Streets, addresses and GPS",
    summary: "Name streets with street signs, get an address and find your way.",
    keywords: "traffic light stop sign speed limit speeding ticket street light street sign road builder crosswalk intersection sidewalk lanes address gps navigation directions map road avenue house number apartment",
    body: `## Street signs
- Only admins can get a **Street Sign**, with **/street > Get a street sign** or **/give**. It can't be bought or crafted.
- Place it on the ground. Type the street's name and pick the ending: St, Ave, Rd, Way, Ct and more, or none (like Broadway). For a corner, add the cross street.
- Signs with the same name belong to the same street. The street runs from sign to sign.
- Tap a sign to change it or take it down (admins, or the owner of the plot it stands on). Only admins get the sign back.

## Building roads (admins)
- Type **/street** and choose **Build a road**. Hold the **Road Builder**, tap the ground where the middle of the road starts, then tap where it ends (12 to 300 blocks away).
- Pick a size: **Side street** (5 blocks wide), **Street** (9, one lane each way) or **Main road** (19, two lanes each way, best for trucks). Then pick the sidewalk, the name, the surface, what stands at crossings, the speed limit and street lights. Nothing changes until you press **Build the road**.
- Plants, trees and small hills in the way are cleared and dips are filled. On a slope the road climbs 1 block every 3.
- Cross another road and you get an intersection with crosswalks and a corner sign. End at another road and you get a T-junction.
- It won't build through plots, chests, furniture or water.
- Roads run straight. For a turn, start a new road where the last one ended and give it its own name.
- Changed your mind? **/street > Take away a road** puts the land back, newest road first. Its signs and lights go with it.

## Traffic lights and road signs
- **Traffic lights** take turns by themselves: green, yellow, red. **Street lights** turn on when it gets dark.
- The Road Builder adds them for you. The usual choice is traffic lights where a main road crosses, stop signs everywhere else, and a speed limit of 30, 40 or 50 km/h by road size.
- For a road you built by hand, admins get them in **/street > Signs and lights**. Stand on the road and place it at the side: the front faces you.
- One **Speed Limit** sign sets the limit for the whole road. Tap it to change the limit on all its signs.
- Drive more than 10 km/h over the limit and you get a warning first. Keep going and you get a **speeding ticket**: $25, double from 20 km/h over and triple from 30. Pay or contest it in **/police**.
- Staff change the ticket price in **/police setup > Rules** (0 turns tickets off). Officers can still fine anyone who runs a red light or a stop sign.

## Addresses
- Plots next to a street get a house number by themselves. Change yours in the **Plot Manager > Address**, or make it **Unlisted** so GPS and the map won't show it.
- Apartments in one building share a number and each has its own Apt.
- Somewhere that isn't a plot? Stand there and use **GPS > Add or change an address**.

## GPS
- Open **GPS** on your phone and type an address, or type **/gps 123 Galaxy Ave**. An arrow above the hotbar shows the way along the streets. **/gps stop** ends the trip.
- On the website, type the address in **Find** on the [Server Map](https://galaxymc.us/map).

## Addresses in chat
Addresses that exist in the game can be typed in chat, in game and on the website. On the website they open the map. **Never share your real-life address**: those stay blocked.` },
  { id: "restaurants", group: "City life", icon: "flame", title: "Restaurants and the Farmers Market",
    summary: "Order food, run a restaurant with Chefs and Waiters, sell crops.",
    keywords: "pizza slice pie tray soda cola drink ingredients cheese flour restaurant food dish cook chef waiter menu tip hunger cooking stove farmers market crops",
    body: `- **/restaurant** inside a restaurant shows the menu. Dishes fill more hunger than normal food.
- Run your own: link it to your company, set a menu and prices, hire **Chefs** and **Waiters**.
- Dishes are cooked on a **Cooking Stove**. Customers pay up front and can tip.
- **/farmers** opens the Farmers Market: sell crops to restaurants and stores, or post what you want to buy.

## Ingredients
Dishes are cooked from ingredients: flour, pizza dough, pizza sauce, cheese, pepperoni, sausage, buns, pasta and tortillas. Ingredients **can't be crafted**. Factories make them, stores sell them, and the Shop has them under **Groceries** at a higher price.

## Pizza
- Cook **pizza slices** at the stove from dough, sauce and cheese. Add pepperoni or a brown mushroom for the other kinds.
- Place a **Pizza Tray** and tap it with a slice to put it on. Sneak and tap to add all the slices you're holding. **8 slices** make a whole pie, all of one kind.
- Tap the tray with an empty hand to take **one slice**, then eat it like any food.

## Drinks
Crafty Cola, Berry Soda, Citrus Soda, Root Beer, Apple Juice and Milkshakes come from factories and stores only.` },
  { id: "hotels", group: "City life", icon: "homes", title: "Hotels",
    summary: "Stay the night with a key card, or run a hotel with rooms and room service.",
    keywords: "hotel motel resort room night key card front desk check in check out room service receptionist housekeeper guest lobby stay",
    body: `## Staying at a hotel
- Open **Search** and pick **Hotels** to see which ones have free rooms. GPS takes you there.
- Tap the **Front Desk**, pick a room and how many nights (up to 7). A night is **24 hours** from when you check in.
- You get a **Key Card**. Your room's door only opens for you, for anyone carrying one of its cards, and for the hotel's owner, builders and staff.
- **Use the key card** for room service, the way to your room, extra cards for up to 3 friends, more nights, or to check out. Lost a card? A new one cancels the old ones.
- You can use the bed, chests and furniture in your room, but you can't build.
- Check out early and you get back the nights that haven't started. **Take your things with you**: what's left in the room stays with the hotel.

## Running a hotel
1. Build it in your own plot. Craft a **Front Desk** (gold ingot, 2 quartz slabs, 5 dark oak planks and a book), place it in the lobby and tap it. Link your company.
2. Your company needs a **Hotel** license before guests can check in. Apply in **/business > your company > Licenses**.
3. Craft **Key Card Locks** (2 iron ingots and a redstone make 2). Put one on the **hallway wall next to each room's door** and tap it to set the room number and price. The closed space behind that door becomes the room, with its bathroom.
4. The light on the lock is **green** when the room is free and **red** when it's taken.

- Everyone can use the hotel's other doors. Put a **Door Lock** next to doors that are only for you.
- Each night's price goes to the hotel when that night starts.

## Hotel staff
Set these job titles in **/business > Team**:
- **Receptionist**, **Front Desk**, **Concierge** or **Manager**: checks guests in and earns the desk's cut of the first night.
- **Housekeeper** or **Cleaner**: can open every room.

## Room service
Tap the Front Desk and pick **Room service** to open a kitchen (a restaurant in the same plot). Guests order from their room, Chefs cook, and the Waiter with the order can open that room's door.` },
  { id: "fashion", group: "City life", icon: "sparkles", title: "Seasonal fashion",
    summary: "Limited outfits each season, sold by clothing stores.",
    keywords: "fashion outfit clothes season store wear hat shoes",
    body: `- Each season has its own limited outfits: a hat, a top, bottoms and shoes.
- **/fashion** shows this season's looks and where to buy them.
- Any business can stock fashion at wholesale and sell it from shop chests or a register.
- Outfits are only sold during their season, so collect them while you can.` },
  { id: "pets", group: "City life", icon: "paw", title: "Pets",
    summary: "Penguins, Dumplings, Blubs and Bunnies that level up, and how to feed, wash and play with them.",
    keywords: "pet penguin dumpling blub bunny level perk tame feed food bowl wash shampoo bath ball fetch bed sleep hungry dirty supplies",
    body: `- Tame a penguin with fish. It follows you, fights for you, and only you can use it.
- **/pet** lists your pets: bring one to you, send it home, play or do tricks. Each pet's page shows its Fun, Fed and Clean meters.
- Pets **level up** (1 to 20) from time with you, play and tricks. Levels 5, 10, 15 and 20 unlock perks.
- Your pets and their levels show on your website profile.

## Pet care
Pets slowly get hungry and grubby while they're with you (never while you're away). A hungry or dirty pet gets bored faster, and a hungry one levels up more slowly.
- **Pet Food:** tap your pet with it to feed it.
- **Food Bowl:** tap it with Pet Food to fill it (4 servings). Hungry pets nearby walk over and eat by themselves, so pets that live at home stay fed.
- **Pet Shampoo:** tap your pet with it for a bubbly bath. Each bottle is one bath.
- **Toy Ball:** tap your pet with it and it runs after the ball and brings it back. The ball is never used up.
- **Pet Bed:** at night, pets near a bed curl up and sleep in it. They heal while they sleep and don't get hungry or bored. Play with a pet to wake it up.

Pet Supplies can't be crafted. Buy them in a store or under **Pet Supplies** in the Shop. Companies can make them in a factory and sell them.` },

  // ---------- Fun and events ----------
  { id: "events", group: "Fun and events", icon: "calendar", title: "Events, leagues and clubs",
    summary: "Server events, player events with tickets, sports leagues, clubs and fishing.",
    keywords: "events tickets concert league team club fishing tournament reminder",
    body: `Everything is in **#Events**.

- **Calendar**: server events. Tap Remind me to get a notification before they start.
- **Player events**: anyone can host a concert, party or show. Tickets are paid by card, and refunded if it's cancelled.
- **Leagues**: teams play a season and report their results. Champions share the prize.
- **Fishing**: tournaments where the heaviest catch wins. Any day, the **Fisher** job (/jobs) pays $1 for every fish you reel in.
- **Clubs** (in #Town Chat > Clubs): groups with their own chat and badge.

Your dashboard in **#Home** shows what's on today.` },
  { id: "minigames", group: "Fun and events", icon: "minigames", title: "Minigames",
    summary: "Bedwars, parkour, races and more from the Minigame Center.",
    keywords: "minigames bedwars parkour race pvp arena skyblock creative computer",
    body: `- **/minigames** (or a computer at spawn) opens the Minigame Center: join, watch or host a game.
- **Bedwars**: protect your bed and break the others. Your stats are on the Leaderboards page.
- **/parkour**: courses with record times.
- Skyblock and Creative have their own worlds, reached from the hub.` },
  { id: "holidays", group: "Fun and events", icon: "gift", title: "Holidays and seasons",
    summary: "Holiday gifts, games and limited furniture all year.",
    keywords: "holiday winter christmas chanukah new year gifts season pass event",
    body: `- **/holiday** shows the current holiday: a gift each day you join, a daily holiday game and the Holiday Shop.
- **/winter** runs in December: a gift calendar, Snowball Fight and winter furniture.
- On New Year's Eve there's a countdown and fireworks at midnight.
- The **Season Pass** page has rewards you unlock by playing.` },
  { id: "newspaper", group: "Fun and events", icon: "book", title: "The Galaxy Gazette",
    summary: "The daily player newspaper, and how to write for it.",
    keywords: "newspaper gazette article write paper news",
    body: `- The Gazette comes out every morning in **#Updates > The Galaxy Gazette** and with **/paper** in game.
- Anyone can write an article. Staff review it before it's printed.
- Each paper also has an automatic "Around GalaxySMP" round-up.` },

  // ---------- Website and community ----------
  { id: "website", group: "Website and community", icon: "globe", title: "Using the website",
    summary: "Your dashboard, notifications, light and dark mode and the app.",
    keywords: "website dashboard plan your day milestones achievements quick actions shortcuts notifications bell theme light dark mode app install account",
    body: `## Your dashboard
**#Home** in Community is your dashboard: your money, inbox, today's events, your town, your work and the newest photos.

## Plan your day
The top card in **#Home** lists what's worth doing today, most urgent first: bills and loan payments, trade offers and town votes waiting for you, your event tickets, the daily reward and your next milestone.

## Milestones
Every player profile has **Milestones** next to the in-game achievements: goals for Biz, the Bank, towns, clubs, events, trades and Community, like starting a company, paying off a loan or becoming a mayor. They unlock by themselves.

## Quick actions
At the top of **#Home** are quick actions: one tap to the Live Map, Wrapped, Bank, Biz, Store, Season Pass, Leaderboards, Events, Gallery, Voice Chat, Server Status and Help. In any channel, the **lightning button** in the top bar opens the same list.

## Notifications
- The **bell** at the top holds everything in one place: mentions, mail, bank alerts, permits, court news and more. Use the filters along the top.
- Choose what reaches your phone in **Account > Notifications**.

## Light and dark
Switch between Light, Dark and Auto from your profile menu (tap your face at the top right).

## The app
Add GalaxySMP to your home screen for the app version, with phone notifications.` },
  { id: "status", group: "Website and community", icon: "activity", title: "Server status",
    summary: "Is the server up, who's online and how smoothly it runs.",
    keywords: "status online offline down lag tps health players chat uptime",
    body: `The **Status** page shows:
- Whether the server is **online**, and how many people are playing.
- **Server health**: Smooth, A little slow or Laggy, from how many ticks a second the server runs (20 is perfect).
- **Online now** and a **live chat** feed (signed in).
- **Uptime** for the last 30 days, and the best times to play.` },
  { id: "community", group: "Website and community", icon: "chat", title: "Community chat",
    summary: "Channels, messages, the Gallery, voice and Stages.",
    keywords: "community chat channel message dm friends polls vote timeline activity feed voice stages gallery screenshots builds",
    body: `- **#Chat** is shared with the game: messages go both ways.
- **Messages** are private chats with friends.
- **Polls**: tap **+** next to the message box and choose Poll to ask a quick question in any channel. Everyone gets one poll a day; Galaxy+ and Galaxy Pro+ members can post as many as they like.
- **#Timeline** shows what's happening: new players and achievements, new businesses and big stock trades, new towns, mayors and clubs, player events and league champions. Use the filters at the top.
- **#Builds** has Builds, the Screenshots wall and the **Gallery** with every photo in albums.
- **Voice Chat** works on the website and in game (proximity voice).
- **Stages** are live shows anyone can watch.
- **#Support** has this Help Center and your tickets with staff.` },
  { id: "wrapped", group: "Website and community", icon: "sparkles", title: "Galaxy Wrapped",
    summary: "Your year on GalaxySMP, with a quiz about yourself.",
    keywords: "wrapped recap year stats quiz know yourself share picture player type hours",
    body: `**Galaxy Wrapped** tells the story of your time on GalaxySMP. Open it at [galaxymc.us/wrapped](/wrapped).
- **When:** a recap every two months, and a big one for the whole year on December 1. You get a notification when yours is ready.
- **How well do you know yourself?** Before the big numbers you guess first: your hours, your busiest month, your closest friend and more. You get a score at the end.
- **Getting around:** tap the right side for next and the left side for back. Hold to pause. Questions wait until you answer or skip them.
- **Player type:** wipe the fogged glass with your finger to see it.
- **Share:** the last card is a picture you can save, send or post on #Timeline.` },
  { id: "store", group: "Website and community", icon: "store", title: "The Store and ranks",
    summary: "Galaxy+ and Pro+, ranks, crates and gift cards.",
    keywords: "store buy rank galaxy+ pro+ plan subscription crate key gift card donate",
    body: `- The **Store** sells ranks, crate keys, cosmetics and gift cards.
- **Galaxy+** and **Pro+** are monthly plans with perks like more homes, hosting minigames and chat pictures. **My membership** in Search shows yours.
- Crate odds are listed on the **Crate Odds** page.
- Gift cards can be sent to a friend.` },
];

export function guideById(id) {
  return GUIDES.find((g) => g.id === id) || null;
}

const words = (t) => String(t).toLowerCase().match(/[a-z0-9+]{2,}/g) || [];
// Guides that match a search, best first (title and keywords count more than the text).
export function searchGuides(text, max = 6) {
  const q = words(text).filter((w) => w.length > 2 || /\d/.test(w));
  if (!q.length) return [];
  return GUIDES.map((g) => {
    const head = `${g.title} ${g.keywords} ${g.summary}`.toLowerCase();
    const body = g.body.toLowerCase();
    const score = q.reduce((n, w) => n + (head.includes(w) ? 3 : body.includes(w) ? 1 : 0), 0);
    return { g, score };
  }).filter((x) => x.score >= Math.min(3, q.length * 2)).sort((a, b) => b.score - a.score).slice(0, max).map((x) => x.g);
}
