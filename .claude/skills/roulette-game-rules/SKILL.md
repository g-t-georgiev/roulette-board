---
name: roulette-game-rules
description: Complete specification for Roulette including table architecture, visual design, wheel anatomy, croupier flow, multiplayer turns, and payouts.
---

# Complete Roulette Game Specification

## 1. Table Architecture & Visual Design

### A. Overall Table Layout & Orientation

- **Table Shape:** Classic casino half-moon or rectangular kidney-shaped table framed by a padded leather armrest (**bumper**) and polished mahogany/walnut wood trim.
- **Felt Surface:** Rich **casino baize green** (`#0F5132` to `#146C43` subtle radial felt texture) with crisp **white or gold painted grid lines** (`2px` stroke) and subtle drop shadows under chips and wheel hardware.
- **Spatial Zones (Left-to-Right Standard Casino View):**
  1. **Left Zone — The Wheel Well:** Recessed circular housing holding the roulette wheel, angled slightly toward the camera (or top-down 2D view). Includes a vertical **Marquee / History Board** mounted on the edge showing the last `10–15` winning numbers color-coded (Red/Black/Green) plus hot/cold stats.
  2. **Center Zone — The Betting Felt (Layout):**
     - **Zero Section (Left Edge of Grid):** A green trapezoidal/pointed header cell for `0` (European) or two stacked cells (American) spanning the full height of the 3 number rows. On the American table `00` is on top, next to `3` and `2`, and `0` is at the bottom, next to `1` and `2`.
     - **Main Number Grid (Horizontal Orientation):** `3` horizontal rows x `12` vertical columns reading left-to-right:
       - **Top Row:** `3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36`
       - **Middle Row:** `2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35`
       - **Bottom Row:** `1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34`
     - **Column Bet Boxes (Right Edge of Grid):** Three `2:1` boxes aligned to the right of each horizontal row.
     - **Outside Bet Section (Below Main Grid):**
       - **Row 1 (Dozens):** Three wide boxes spanning 4 columns each: `1st 12`, `2nd 12`, `3rd 12`.
       - **Row 2 (Even-Money):** Six equal boxes spanning 2 columns each: `1 to 18`, `EVEN`, `RED` (red diamond icon), `BLACK` (black diamond icon), `ODD`, `19 to 36`.
  3. **Top / Dealer Zone — Croupier Station:**
     - Positioned across the table from the players.
     - Contains the **Chip Float (Bank Tray)** with neatly racked house chips, the **Dolly** resting spot when inactive, and the croupier avatar/status banner displaying current announcements.
  4. **Bottom / Perimeter Zone — Player Seats & HUD:**
     - Player seats arranged along the curved outer bumper (`Seat 1` to `Seat N`).
     - Each seat displays: Player Name/Avatar, Assigned Chip Color badge, Current Balance, Total Active Bet, and a **Turn Indicator Ring** (glowing highlight when it is that player's turn).

### B. Wheel Visual Anatomy

- **Outer Bowl:** Deep gloss wood grain with brass/chrome trim and `8` metallic **diamond deflectors** staggered along the sloped apron.
- **Spinning Rotor (Wheel Head):**
  - Central brass **turret** with 4–6 decorative cross-handles used by the croupier to spin the wheel.
  - Alternating **Red** (`#C81E1E`) and **Black** (`#1A1A1A`) pockets with **Green** (`#059669`) for `0`/`00`, separated by shiny metallic **frets**.
  - Crisp white radial numbers oriented facing outward toward the rim.
- **The Ball:** Small, high-contrast ivory/white sphere (`#F8FAFC`) with specular highlight and subtle motion trail during high-speed spins.

### C. Chips & Interactive Hotspots

- **Chip Design:** Ridged casino clay-composite look with dual-tone edge stripes, inner inlay ring, and clear numeric denomination (`1, 5, 25, 100, 500`).
- **Multiplayer Chip Distinction:** Tinted with each player's assigned seat color (or colored outer ring) so stacked bets remain visually identifiable.
- **Chip Stacking:** Multiple chips on the same spot render with a vertical `2px–4px` Y-offset stack and a small floating badge showing total bet value on hover.
- **Hover & Hotspot Feedback:**
  - Moving the cursor over any valid hotspot (center of number, vertical line between two numbers, horizontal line, 4-way corner intersection, outer border) **illuminates all numbers covered by that bet** with a soft gold/white highlight (`rgba(255, 215, 0, 0.25)`).
  - Shows a tooltip preview: e.g., _"Split (14, 17) — Pays 17:1"_.

### D. The Dolly (Winning Marker)

- **Appearance:** Clear acrylic/glass chess-pawn or flared cylinder marker with a brass base (`~35px` diameter).
- **Behavior:** Slides/drops smoothly onto the center of the winning number square on the felt during `DOLLY_PLACEMENT`, casting a soft shadow and pulsing gently while winners are paid.

---

## 2. Wheel Variants & Sequences

- **European (Single-Zero - Default):** 37 pockets (`0` to `36`). House edge: `2.70%`, or `1.35%` on even-money bets with _La Partage_ and about the same with _En Prison_.
  - Clockwise order: `0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26`
- **American (Double-Zero):** 38 pockets (`0, 00, 1` to `36`). House edge: `5.26%`, except the Top Line bet at `7.89%`.
  - Clockwise order: `0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1, 00, 27, 10, 25, 29, 12, 8, 19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2`
- **Colors:**
  - **Green:** `0`, `00`
  - **Red:** `1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36`
  - **Black:** `2, 4, 6, 8, 10, 11, 13, 15, 17, 20, 22, 24, 26, 28, 29, 31, 33, 35`

---

## 3. Multiplayer Turn Flow & Croupier Lifecycle

### Turn Modes

- **Mode A: Sequential Turn-Based (Default for Pass-and-Play / Turn Games):**
  - Players sit in `Seat 1..N`. Active player's seat HUD glows; other seats are locked.
  - Active player controls: `Chip Selector`, `Undo Last Chip` (a racetrack bet is undone as a whole), `Clear All`, `Double (2x)`, `Rebet`, and `Confirm / End Turn`.
  - Once all players confirm, the Croupier initiates the spin.
- **Mode B: Simultaneous Open Table:** All players place bets concurrently before a countdown timer reaches `0`.

### Online Tables

- Always Mode B, with 1 to 4 humans and no bots. The table has the rules and limits of the player who opened it, and everyone starts with `$1,000`.
- The first bet starts a countdown of 20 seconds for everyone. The wheel spins earlier when every connected player is ready. A changed bet takes back `Ready`.
- The server draws the number. Each screen shows the same result with its own throw. The next round opens when all screens are done, or after 30 seconds.
- A player who loses the connection keeps the seat, until someone else needs it. A player without money starts again with `$1,000`.

### Challenges & Tournament

- Everyone starts with `$1,000`. A spin counts when its bets are paid.
- **Challenge:** Reach a balance within a number of spins. Bots do not count when a human plays.
- **Tournament:** The highest balance after `15` spins wins, bots included.
- Both end early when no human has a balance of `tableMin` or a bet in prison.

### Bots

Bots differ only in how they pick bets and stakes. They see past rounds and never the next number.

### Round State Machine

1. `BETTING_OPEN`: Croupier announces _"Place your bets"_. Felt hotspots active; players place chips within `[tableMin, tableMax]`.
2. `SPIN_INITIATED`: Croupier spins rotor clockwise and launches ball counter-clockwise along outer ball track.
3. `NO_MORE_BETS`: Ball slows near drop point. Croupier announces _"No more bets"_ and waves hand across felt; all chip placement locks immediately. Only then is the winning pocket drawn, via secure RNG (`crypto.getRandomValues`), so no bet can be placed after the result exists.
4. `BALL_DROP_AND_SETTLE`: Ball bounces off diamond deflectors and settles in winning pocket.
5. `DOLLY_PLACEMENT`: Croupier announces winning number/color/parity and places the **Dolly** on the winning felt cell. All winning numbers/boxes glow.
6. `SWEEP_AND_PAYOUT`:
   - Losing chips slide/sweep toward the Croupier's Chip Float.
   - Winning payouts (`stake + stake * payoutRatio`) spawn next to winning stacks and slide into each winning player's seat balance.
7. `ROUND_CLEANUP`: Croupier lifts the Dolly; board clears and transitions to `BETTING_OPEN`.

---

## 4. Bet Types & Payouts (To-1)

- **Inside Bets:**
  - **Straight Up (1 number):** `35:1`
  - **Split (2 orthogonal neighbors on grid):** `17:1`. Zero splits: `0-1`, `0-2`, `0-3` (European); `0-00`, `0-1`, `0-2`, `00-2`, `00-3` (American)
  - **Street (3 numbers in 1 vertical column of the horizontal layout):** `11:1`
  - **Corner (4 numbers meeting at an intersection):** `8:1`
  - **Trio (European: `0,1,2` or `0,2,3`; American: `0,1,2`, `0,00,2` or `00,2,3`):** `11:1`
  - **First Four (European: `0,1,2,3`):** `8:1`
  - **Top Line / Basket (American: `0,00,1,2,3`):** `6:1`
  - **Six Line (6 numbers across 2 adjacent vertical columns):** `5:1`
- **Outside Bets (Lose on `0`/`00` unless _La Partage_ returns 50% on even-money bets):**
  - **Column (12 numbers in a horizontal row):** `2:1`
  - **Dozen (`1st 12`, `2nd 12`, `3rd 12`):** `2:1`
  - **Red / Black:** `1:1`
  - **Even / Odd:** `1:1`
  - **Low (`1–18`) / High (`19–36`):** `1:1`

### Zero Rules (European, Even-Money Bets Only)

The table uses one of these when the ball lands on `0`:

- **None:** The bet loses.
- **La Partage:** Half of the stake comes back.
- **En Prison:** The whole stake stays for the next spin and cannot be changed. If the bet wins then, the player gets only the stake back. On another `0` it stays in prison. Otherwise it loses.

### Lucky Numbers (Optional)

- When betting closes, `1–4` random numbers become lucky, each with a multiplier from `50` to `500`. The winning pocket does not depend on them.
- A straight-up bet on a lucky number that wins pays its multiplier to 1. Every other straight-up win pays `29:1` instead of `35:1`. All other bets pay as usual.
- The weights of the multipliers in `src/engine/luckyNumbers.ts` keep the house edge of the European table at `2.70%`. Change them only together with the test that checks this.

## 5. Additional Notes

- Notice that in the standard horizontal casino table layout above, rows and columns visually transpose compared to a vertical list (1, 2, 3 runs bottom-to-top vertically, while 1, 4, 7... runs left-to-right horizontally). Be careful not to draw the grid sideways or misaligning the 1st 12 / 2nd 12 / 3rd 12 boxes underneath!
