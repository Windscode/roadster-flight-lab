// Load the complete dictionary before the first DOM pass. The renderer is
// lazy and can fail independently of a usable English research workspace.
import {registerTranslations,observeTranslations,bindLanguageSelectors} from './i18n.js';
import './locale-base.js';
import './i18n-release-200-en.js';
import './i18n-release-314-en.js';
import './i18n-release-315-en.js';
import './i18n-release-316-en.js';
import './i18n-release-317-en.js';
import './i18n-release-318-en.js';
import './i18n-release-319-en.js';
import './i18n-release-100-en.js';
import './i18n-capture-en.js';
import './i18n-controls-311-en.js';
import './i18n-render-313-en.js';
import {entries as visual311Entries} from './i18n-visual-311-en.js';
registerTranslations(visual311Entries);

observeTranslations();
bindLanguageSelectors();
