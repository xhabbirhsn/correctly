// main.js
const { app, BrowserWindow, globalShortcut, ipcMain, clipboard, BrowserView } = require("electron");
const path = require("path");
require("dotenv").config();

// Keyboard automation for copy/paste to the foreground app
const { keyboard, Key, sleep } = require("@nut-tree-fork/nut-js");

// Configure nut.js for reliability on Windows
keyboard.config.autoDelayMs = 10;

// --- Gemini API configuration ---
const GEMINI_API_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=AIzaSyB-I7uqiiaJ9FJvcXTA2rAuwrYfH5p6DQE';


// Small helper: safely copy current selection to clipboard
async function captureSelectionText() {
  // Remember previous clipboard
  const prev = clipboard.readText();
  console.log("Previous clipboard content:", prev);
  
  // Clear clipboard to ensure we detect new content
  clipboard.clear();
  console.log("Clipboard cleared");
  
  // Send Ctrl+C to the currently active window (not our Electron app)
  console.log("Sending Ctrl+C to active window...");
  
  try {
    // Use a more reliable method that works across different applications
    await keyboard.pressKey(Key.LeftControl);
    await keyboard.pressKey(Key.C);
    await keyboard.releaseKey(Key.C);
    await keyboard.releaseKey(Key.LeftControl);
    
    // Wait for the clipboard to be populated
    await sleep(500);
    
    let text = clipboard.readText().trim();
    console.log("Clipboard after Ctrl+C:", text);
    
    // If we didn't get any text, try again with longer delay
    if (!text) {
      console.log("No text captured, trying again...");
      await keyboard.pressKey(Key.LeftControl);
      await keyboard.pressKey(Key.C);
      await keyboard.releaseKey(Key.C);
      await keyboard.releaseKey(Key.LeftControl);
      await sleep(500);
      text = clipboard.readText().trim();
    }
    
    // If we still don't have text, restore previous clipboard and return empty
    if (!text) {
      console.log("Still no text captured, restoring previous clipboard");
      clipboard.writeText(prev);
      return { text: "", prevClipboard: prev };
    }
    
    console.log("Successfully captured text:", text.substring(0, 100) + (text.length > 100 ? "..." : ""));
    return { text, prevClipboard: prev };
    
  } catch (error) {
    console.error("Error in text capture:", error);
    clipboard.writeText(prev); // Restore previous clipboard on error
    return { text: "", prevClipboard: prev };
  }
}

// Paste text to the active app (Ctrl+V), preserving prev clipboard
async function pasteTextAndRestore(text, prevClipboard) {
  const current = clipboard.readText();
  clipboard.writeText(text);

  // Simulate Ctrl+V
  await keyboard.pressKey(Key.LeftControl);
  await keyboard.pressKey(Key.V);
  await keyboard.releaseKey(Key.V);
  await keyboard.releaseKey(Key.LeftControl);

  // Give the app time to receive paste, then restore old clipboard
  await sleep(150);
  clipboard.writeText(prevClipboard || current);
}

// Create the small always-on-top popup window
let popup;
function createPopup() {
  popup = new BrowserWindow({
    width: 720,
    height: 520,
    resizable: false,
    alwaysOnTop: true,
    frame: false,
    transparent: false,
    skipTaskbar: false,
    show: false,
    icon: path.join(__dirname, "correctly-icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  popup.loadFile("render.html");
  popup.on("closed", () => (popup = null));
}

// Toggle popup visibility (create if needed)
function showPopup() {
  if (!popup) createPopup();
  popup.show();
  popup.focus();
}

// --- Gemini API grammar correction ---
async function correctWithGemini(text) {
  const payload = {
    system_instruction: {
      parts: [
        { text: "You are a grammar and style correction assistant. Your only task is to correct grammar, spelling, punctuation, and sentence structure while keeping the original meaning. Do not explain, expand, or add extra details. Return only the corrected paragraph." }
      ]
    },
    contents: [{
      parts: [{
        text: `Correct the following paragraph. Return only the corrected version, nothing else:\n\n ${text}`
      }]
    }]
  };

  const response = await fetch(GEMINI_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`Gemini API error: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  const out = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
  return out;
}

// Register global hotkey
function registerHotkey() {
  // Alt+G for auto-replace mode
  const ok = globalShortcut.register("Alt+G", async () => {
    try {
      console.log("Alt+G pressed - starting auto-replace");
      const { text, prevClipboard } = await captureSelectionText();
      console.log("Captured text:", text);
      console.log("Text length:", text?.length || 0);
      
      if (!text) {
        console.log("No text captured - showing error popup");
        showPopup();
        popup.webContents.send("grammar:show", {
          original: "",
          corrected: "",
          error: "No text selected. Highlight text in any app, then press Alt+G."
        });
        return;
      }

      console.log("Text captured successfully, calling Gemini API...");
      // Call Gemini API directly without showing popup
      const corrected = await correctWithGemini(text);
      console.log("Gemini response:", corrected);

      if (corrected && corrected !== text) {
        console.log("Replacing selected text with corrected version");
        // Directly replace the selected text with corrected version
        await pasteTextAndRestore(corrected, prevClipboard);
      } else {
        console.log("No correction needed or API failed");
      }
    } catch (e) {
      console.error("Error in auto-replace:", e);
      showPopup();
      popup.webContents.send("grammar:show", {
        original: "",
        corrected: "",
        error: `Auto-replace failed: ${e?.message || String(e)}`
      });
    }
  });

  // Alt+M for modal mode (original functionality)
  const okModal = globalShortcut.register("Alt+M", async () => {
    try {
      console.log("Alt+M pressed - starting modal mode");
      const { text, prevClipboard } = await captureSelectionText();
      console.log("Captured text:", text);
      console.log("Text length:", text?.length || 0);
      
      if (!text) {
        console.log("No text captured - showing error");
        showPopup();
        popup.webContents.send("grammar:show", {
          original: "",
          corrected: "",
          error: "No text selected. Highlight text in any app, then press Alt+M."
        });
        return;
      }

      console.log("Text captured successfully, showing working state");
      showPopup();
      popup.webContents.send("grammar:working", { original: text });

      console.log("Calling Gemini API...");
      const corrected = await correctWithGemini(text);
      console.log("Gemini response:", corrected);

      popup.webContents.send("grammar:result", {
        original: text,
        corrected,
        prevClipboard
      });
    } catch (e) {
      console.error("Error in modal mode:", e);
      showPopup();
      popup.webContents.send("grammar:show", {
        original: "",
        corrected: "",
        error: e?.message || String(e)
      });
    }
  });

  if (!ok) {
    console.error("Failed to register global hotkey Alt+G");
  }
  
  if (!okModal) {
    console.error("Failed to register global hotkey Alt+M");
  }
  
  console.log("Hotkeys registered:");
  console.log("- Alt+G: Auto-replace mode (direct text replacement)");
  console.log("- Alt+M: Modal mode (show popup for review)");
}

// IPC from popup
ipcMain.handle("grammar:accept-replace", async (_evt, payload) => {
  const { corrected, prevClipboard } = payload || {};
  if (!corrected) return;
  await pasteTextAndRestore(corrected, prevClipboard);
  if (popup) popup.hide();
});

ipcMain.handle("grammar:copy-only", async (_evt, payload) => {
  const { corrected } = payload || {};
  if (corrected) clipboard.writeText(corrected);
  if (popup) popup.hide();
});

ipcMain.handle("grammar:cancel", async () => {
  if (popup) popup.hide();
});

app.whenReady().then(() => {
  // Auto-launch at Windows startup
  app.setLoginItemSettings({
    openAtLogin: true,
    path: app.getPath("exe"),
    openAsHidden: true // <--- important to start in background
  });

  // Create popup only when hotkey is pressed
  registerHotkey();
});


app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});
