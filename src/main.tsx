// FIRST, before anything that could build a Zod schema. See zodJitless.ts.
import './utils/zodJitless';
// Next, before anything that reads the browser's storage.
import './utils/storageStandIn';
import { createRoot } from 'react-dom/client';
import App from './app/App.tsx';
import './index.css';
import { installFunctionRegionInterceptor } from './utils/api/functionRegion';
import { installRuntimeIssueCapture } from './utils/quality/runtimeIssueReporter';
import { installConnectivityMonitor } from './utils/network/connectivity';
import { ignoreStrayFileDrops } from './utils/strayFileDrops';
import { followLaunchedLinks } from './utils/pwa/launchedLinks';

// Before the first render, so no request can escape unpinned. See
// functionRegion.ts for the measurement and the failover trade-off.
installFunctionRegionInterceptor();

// Error capture for the admin Issues dashboard: handled errors, API failures
// the server cannot see, and breadcrumbs. Installed after the region
// interceptor so it observes the final request as sent.
installRuntimeIssueCapture();

// Offline / unreachable detection for the offline screen, and what tells React
// Query to pause and later refetch. Last, so it sees requests as sent.
installConnectivityMonitor();

ignoreStrayFileDrops();

// A link tapped while the installed app is open.
followLaunchedLinks();

createRoot(document.getElementById('root')!).render(<App />);
