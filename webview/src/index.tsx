import '@vscode/codicons/dist/codicon.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import './components/graph/graph.css';
import './dialogs.css';
import './interface.css';

const container = document.getElementById('root');

if (!container) {
    throw new Error('Root element was not found.');
}

createRoot(container).render(
    <StrictMode>
        <App />
    </StrictMode>
);
