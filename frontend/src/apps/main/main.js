import { createApp } from 'vue';
import '../../styles/themes.css';
import '../../styles/base.css';
import { initTheme } from '../../composables/useTheme.js';
import { initDesktopShellClass } from '../../services/desktop.js';
import App from './App.vue';

initTheme('light');
initDesktopShellClass();
createApp(App).mount('#app');
