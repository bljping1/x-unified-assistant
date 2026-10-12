import '../static/background/index.js';
import {installAI} from './ai.js';
import {installReader} from './reader-background.js';
import {installHotspots} from './hotspots-background.js';
import {installXHotspots} from './x-hotspots-background.js';
installAI(chrome);
installReader(chrome);
installHotspots(chrome);
installXHotspots(chrome);

import {installInteractions} from './interactions-background.js';
installInteractions(chrome);
