import { app, BrowserWindow, ipcMain, shell } from 'electron';
import * as path from 'path';
import { setupIpcHandlers, setMainWindow } from './ipc';
import { startJobPoller, stopJobPoller } from './jobPoller';
import { logger } from '../utils/logger';

const isDev = !app.isPackaged && process.env.NODE_ENV === 'development';
const isWindows = process.platform === 'win32';

let mainWindow: BrowserWindow | null = null;

function preloadPath() {
  return path.join(__dirname, '../preload/index.js');
}

function rendererHtmlPath() {
  return path.join(__dirname, '../../renderer/index.html');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1920,
    height: 1080,
    fullscreen: !isDev,
    kiosk: !isDev,
    frame: isDev,
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    icon: path.join(__dirname, '../../../public/icon.png'),
    backgroundColor: '#f8f4ed',
    show: false,
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  mainWindow.webContents.on('did-fail-load', (_event, code, desc, url) => {
    logger.error({ code, desc, url, html: rendererHtmlPath() }, 'Renderer failed to load');
  });

  if (isDev) {
    void mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    void mainWindow.loadFile(rendererHtmlPath());
  }

  setMainWindow(mainWindow);
  mainWindow.on('closed', () => {
    mainWindow = null;
    setMainWindow(null);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  createWindow();
  setupIpcHandlers();
  startJobPoller();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  stopJobPoller();
  if (!isWindows) app.quit();
});

app.on('before-quit', () => {
  stopJobPoller();
});

ipcMain.handle('app:get-version', () => app.getVersion());
ipcMain.handle('app:get-platform', () => process.platform);

ipcMain.on('app:quit', () => {
  app.quit();
});

ipcMain.on('app:restart', () => {
  app.relaunch();
  app.exit(0);
});

process.on('uncaughtException', (error) => {
  logger.error({ err: error }, 'Uncaught exception');
});

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled rejection');
});