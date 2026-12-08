import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { App } from './ui/app';

const root = document.getElementById('app');
if (root) {
  const app = new App(root);
  app.start();
}

registerSW({ immediate: true });
