import { app, Menu, shell } from 'electron'

export function setupMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        {
          label: 'Preferences…',
          accelerator: 'Cmd+,',
          click: (_item, window) => {
            window?.webContents.send('navigate', '/settings')
          }
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'File',
      submenu: [
        {
          label: 'New Message',
          accelerator: 'Cmd+N',
          click: (_item, window) => {
            window?.webContents.send('compose:new')
          }
        },
        { type: 'separator' },
        { role: 'close' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        {
          label: 'Find…',
          accelerator: 'Cmd+F',
          click: (_item, window) => {
            window?.webContents.send('search:focus')
          }
        }
      ]
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Focus Mode',
          accelerator: 'Cmd+Shift+F',
          click: (_item, window) => {
            window?.webContents.send('toggle:focus-mode')
          }
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Go',
      submenu: [
        // Mailbox switching. `registerAccelerator: false` means the menu SHOWS
        // the shortcut but does NOT swallow the keystroke — the renderer's
        // keyboard layer owns Cmd+digit (see useKeyboard.ts) so it works from
        // anywhere and stays in one place. Clicking still navigates via IPC.
        {
          label: 'All Inboxes',
          accelerator: 'Cmd+0',
          registerAccelerator: false,
          click: (_item, window) => {
            window?.webContents.send('navigate:mailbox', 0)
          }
        },
        {
          label: 'First Mailbox',
          accelerator: 'Cmd+1',
          registerAccelerator: false,
          click: (_item, window) => {
            window?.webContents.send('navigate:mailbox', 1)
          }
        },
        {
          label: 'Second Mailbox',
          accelerator: 'Cmd+2',
          registerAccelerator: false,
          click: (_item, window) => {
            window?.webContents.send('navigate:mailbox', 2)
          }
        },
        {
          label: 'Third Mailbox',
          accelerator: 'Cmd+3',
          registerAccelerator: false,
          click: (_item, window) => {
            window?.webContents.send('navigate:mailbox', 3)
          }
        }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' }
      ]
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Keyboard Shortcuts',
          accelerator: 'Cmd+/',
          click: (_item, window) => {
            window?.webContents.send('show:shortcuts')
          }
        }
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
