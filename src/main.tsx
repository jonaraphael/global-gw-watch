import { render } from 'preact';
import { App } from './app';
import { loadRegistry } from './data/load';
import { Wordmark } from './ui/common';
import './style.css';

const root = document.getElementById('app')!;
render(<div class="loading-screen"><h1><Wordmark /></h1><p role="status">Loading registry…</p></div>, root);
loadRegistry().then((registry) => render(<App initialRegistry={registry} />, root)).catch(() => {
  render(<div class="loading-screen"><h1><Wordmark /></h1><p role="alert">The registry could not be loaded.</p>
    <button onClick={() => location.reload()}>Reload</button></div>, root);
});
