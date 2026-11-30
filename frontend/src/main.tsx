import './index.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { acompanharViewport, travarZoom } from './layout/viewport';

// Layout travado: o app ocupa a área visível (teclado incluído) e não dá zoom.
acompanharViewport();
travarZoom();

const raiz = document.getElementById('root');
if (!raiz) throw new Error('Elemento #root não encontrado.');

createRoot(raiz).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
