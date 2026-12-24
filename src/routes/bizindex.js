// Galaxy Business: every feature module registers its routes (and optional 5-minute job) here.
import * as admin from "./bizadmin.js";
import * as insights from "./bizinsights.js";
import * as rep from "./bizrep.js";
import * as invest from "./bizinvest.js";
import * as team from "./bizteam.js";
import * as money from "./bizmoney.js";
import * as images from "./bizimages.js";
import * as gigs from "./bizgigs.js";
import * as talent from "./biztalent.js";
import * as plans from "./bizplans.js";

import * as showcase from "./bizshowcase.js";
import * as tools from "./biztools.js";
import * as commerce from "./bizcommerce.js";
import * as trust from "./biztrust.js";
import * as social from "./bizsocial.js";
import * as monetize from "./bizmonetize.js";
import * as bank from "./bank.js";
import * as contracts from "./contracts.js";
import * as construction from "./construction.js";
import * as banks from "./banks.js";
import * as exchange from "./exchange.js";
import * as realty from "./realty.js";
import * as budget from "./budget.js";
import * as government from "./government.js";
import * as govteam from "./govteam.js";
import * as govmanage from "./govmanage.js";
import * as registry from "./registry.js";
import * as govrecords from "./govrecords.js";
import * as mortgages from "./mortgages.js";
import * as industry from "./industry.js";
import * as mall from "./mall.js";
import * as people from "./bizpeople.js";
import * as manage from "./bizmanage.js";
import * as logos from "./bizlogos.js";
export const MODULES = [admin, insights, rep, invest, team, money, images, gigs, talent, plans, showcase, tools, commerce, trust, social, monetize, bank, banks, contracts, construction, exchange, realty, budget, government, govteam, govmanage, registry, govrecords, mortgages, industry, mall, people, manage, logos];
export const routes = MODULES.flatMap((m) => m.routes || []);

// Runs each module's cron(env) (every 5 minutes). One failing module never stops the others.
export async function cronAll(env) {
  for (const m of MODULES) {
    if (typeof m.cron !== "function") continue;
    try { await m.cron(env); } catch (e) { console.error("business job failed", e); }
  }
}
