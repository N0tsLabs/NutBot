import { createApp } from 'vue';
import '../../styles/themes.css';
import '../../styles/base.css';
import { initTheme } from '../../composables/useTheme.js';
import App from './App.vue';

initTheme('light');
createApp(App).mount('#app');
