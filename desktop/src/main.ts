import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import './styles/main.css';
import './styles/surface.css';

let initialTheme = window.shiftDesktop?.initialTheme;
if (!initialTheme) {
  try { const saved = localStorage.getItem('shift-desktop-theme'); if (saved === 'dark' || saved === 'light') initialTheme = saved; } catch {}
}
document.documentElement.classList.toggle('dark', initialTheme ? initialTheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
app.mount('#app');
