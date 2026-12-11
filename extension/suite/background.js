import '../static/background/index.js';
import {installAI} from './ai.js';
import {installReader} from './reader-background.js';
import {installHotspots} from './hotspots-background.js';
import {installXHotspots} from './x-hotspots-background.js';
installAI(chrome);
installReader(chrome);
installHotspots(chrome);
installXHotspots(chrome, { readLocal: (viewer, at) => readLocalHotposts(chrome, viewer, at) });

import {installInteractions} from './interactions-background.js';
installInteractions(chrome);

import {installGrowth, readLocalHotposts} from './growth-background.js';
installGrowth(chrome);

import {installAihot} from './aihot-background.js';
installAihot(chrome);

import {installRewrite} from './rewrite-background.js';
installRewrite(chrome);

import {installSchedule} from './schedule-background.js';
installSchedule(chrome);

import {installReopen} from './update-background.js';
installReopen(chrome);

import {installActivity30} from './activity30-probe.js';
installActivity30(chrome);
