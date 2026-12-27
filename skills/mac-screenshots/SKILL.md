---
name: mac-screenshots
description: Take screenshots of macOS apps without needing the Mac unlocked, by using a Tart virtual machine. Use before capturing, recording or visually checking any Mac app window, including Mac App Store screenshots. Not for iOS simulators or web pages.
---

# Mac screenshots

Prefer the Tart VM `screenshots`. It has its own logged-in desktop, so it works while the
Mac is locked or in use. Never ask the user to unlock the Mac while the VM is available.
Use the host only when there is no VM.

If the project has its own capture script, use that and point it at the VM (some take
`SCREENSHOT_TART_VM=screenshots`). Read it first: `mac-vm up` may already cover a part of it.

## In the VM

Run `scripts/mac-vm` from this skill's directory. `MAC_VM` picks another VM name.

1. `mac-vm up` starts the VM, waits for its desktop and gives it a 1440x900 Retina display.
   Exit 3 means there is no Tart or no VM: go to "On the host". It prints `started` or
   `already running`. Remember which.
2. `mac-vm push <path to .app>` copies an app or folder into `/tmp/mac-vm/` in the VM.
3. Open it: `tart exec screenshots open -n /tmp/mac-vm/My.app --args -demo YES`
4. Capture it (below), then copy the picture out:
   `tart exec screenshots cat /tmp/mac-vm/shot.png > shot.png`
5. `mac-vm down`, only if step 1 printed `started`. Otherwise something else is using the VM.

Look at every picture before you use it.

- **The app has to capture its own window.** `screencapture`, and any tool that looks at other
  apps, stops at a screen recording prompt that nobody is there to answer. An app may capture
  its own windows without permission: ScreenCaptureKit's `SCShareableContent.currentProcess`,
  then `SCScreenshotManager`. Pick the window whose `windowID` is the `NSWindow`'s
  `windowNumber`: the list also holds the menu bar and the wallpaper, and capturing those
  fails with error -3811. Put this in debug builds only, behind a launch argument that gives
  the output file.
- **Use an unsandboxed build,** or the app can't write the picture to that path.
- **Give every launch flag a value** (`-demo YES`). AppKit takes a stray word as a file to
  open, and the app then starts with no window.
- **Made-up data only.** Never copy the user's own data, accounts or keys into the VM.
- **Never delete the VM or its image,** or run `tart prune`. They are about 40 GB to make again.

## On the host

Only when `mac-vm up` exits 3, or the VM can't do the job (say why).

- Check for the lock screen first. If this prints `Yes`, the Mac is locked:
  `ioreg -n Root -d1 | grep -o '"CGSSessionScreenIsLocked"=[A-Za-z]*'`
- Behind the lock screen a window opens but can't become active, so its buttons are grey. Do
  everything that doesn't need the picture, then say once that the Mac has to be unlocked.
- Capturing takes the front from whoever is using the Mac. Keep it short.
- An ordinary display gives 1x pictures. App Store screenshots need a Retina one.
- Permission prompts are the user's to answer. Don't work around them.

## Making the VM

Ask first: the download is about 34 GB. It needs Apple silicon and Tart
([install](https://tart.run)). Pick an image no newer than the host's macOS.

```sh
tart clone ghcr.io/cirruslabs/macos-golden-gate-base:latest screenshots
tart set screenshots --cpu 6 --memory 8192
```
