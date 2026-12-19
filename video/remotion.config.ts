import { Config } from '@remotion/cli/config';
// The bundled headless shell hangs on this machine; render with the installed Chrome.
Config.setBrowserExecutable('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
Config.setChromiumOpenGlRenderer('angle');
