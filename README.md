# CP-101 Automation Troubleshooting Lab (Allen-Bradley)

An interactive, offline-ready **iPad & Desktop Progressive Web App (PWA)** built for automation technicians practicing real-world control panel troubleshooting on North American (`480VAC / 120VAC / 24VDC`) Allen-Bradley hardware.

**Live App:** https://cynicalkappa.github.io/cp101-automation-simulator/

## Install on iPad (Offline Home Screen App)
1. Open the live URL above in **Safari** on your iPad.
2. Tap the **Share** button (square with upward arrow).
3. Tap **Add to Home Screen** → **Add**.
4. Launch **CP-101 Lab** directly from your Home Screen — works full-screen in Portrait or Landscape and caches locally for offline plant-floor practice.

## What's Inside
* **Reference Panel `CP-101`:** `DISC1` 480VAC Disconnect + LOTO padlock, `CB1`/`CB2`, `CPT1` (480→120VAC), `FU2`–`FU5` pullable fuse holders, `PS1` 1606-XLE 24VDC power supply with foldback physics, `SR1` Guardmaster 440R dual-channel safety relay, `PLC1` CompactLogix `1769-L33ER` with live Studio 5000 ladder viewer, `CR1`/`CR2` ice-cube relays, `M1` Bulletin 100-C starter + `OL1` E1 Plus overload, and `VFD1` PowerFlex 525.
* **Hands-On Service Bench & Pinout Diagrams:** Tap any component to pull fuses/relays onto an isolated off-line bench tester, ohm-check coils and contacts, torque loose terminals, clear mechanical jams, or inspect live interactive component pinout/wiring diagrams.
* **15 Plant-Floor Work Orders + Free Play:** Modules 1–4 covering power distribution, shorts/foldback, dual-channel safety relays, relay coils, voltage drop, 3-wire PNP sensors, open `0V` return traps, `4–20mA` analog loops, and PowerFlex 525 diagnostics.
* **Program Mode:** Write your own ladder logic (XIC, XIO, OTE, OTL, OTU, TON, TOF, CTU, RES, parallel branches) in the Program tab and run the conveyor with it. The safety relay, STO and overload stay hardwired, and your rungs are saved on the device.
* **Guided Mode & Saved Local Progress:** Guided tickets ask questions instead of giving steps: diagnose, name the fault, make it safe, repair, prove it. Hints come only when asked for, every meter reading is explained in plain words, and each ticket ends with a debrief. **Work Order** mode gives no help, and `localStorage` tracks progress and mastery.
