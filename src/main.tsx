import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/base.css';
import './styles/plans.css';
import './styles/paths.css';
import './styles/review.css';
import './styles/rules.css';
import './styles/reports.css';
import '../path/stage-list.css';
import './styles/controls.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
