---
name: roulette-game-rules
description: Strict rules, board topology, payouts, and state mechanics for building a Roulette game.
---

# Roulette Implementation Specification

## 1. Wheel Variants & Sequence
* **European (Single-Zero - Default):** 37 pockets (`0` to `36`). House edge: `2.70%`.
  * Clockwise wheel order: `0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26`
* **American (Double-Zero):** 38 pockets (`0, 00, 1` to `36`). House edge: `5.26%`.
  * Clockwise wheel order: `0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1, 00, 27, 10, 25, 29, 12, 8, 19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2`

## 2. Pocket Color Mapping
* **Green:** `0`, `00`
* **Red:** `1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36`
* **Black:** `2, 4, 6, 8, 10, 11, 13, 15, 17, 20, 22, 24, 26, 28, 29, 31, 33, 35`

## 3. Betting Table Grid Topology (Crucial for Inside Bets)
Numbers `1–36` are arranged in **12 rows and 3 columns** (with `0` / `00` sitting at the top above row 1):
* **Column 1 (Bottom/Left):** `1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34`
* **Column 2 (Middle):** `2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35`
* **Column 3 (Top/Right):** `3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36`
* **Adjacency Rule:** Valid Split (2 numbers) and Corner (4 numbers) bets must only connect orthogonally or diagonally adjacent cells on this exact 3x12 grid.

## 4. Bet Types & Payouts (To-1)
Note: Winning bets return the original stake PLUS `payout * stake`.

### Inside Bets
* **Straight Up (1 number):** `35:1` (includes `0` or `00`)
* **Split (2 adjacent numbers):** `17:1` (e.g., `[1, 2]` or `[1, 4]`)
* **Street (3 numbers in a row):** `11:1` (e.g., `[1, 2, 3]`)
* **Corner / Square (4 numbers meeting at a corner):** `8:1` (e.g., `[1, 2, 4, 5]`)
* **Top Line / Basket (American only - `0, 00, 1, 2, 3`):** `6:1`
* **Trio (European only - `0, 1, 2` or `0, 2, 3`):** `11:1`
* **Six Line / Double Street (6 numbers across 2 adjacent rows):** `5:1` (e.g., `[1, 2, 3, 4, 5, 6]`)

### Outside Bets (All lose on `0` or `00` unless La Partage is enabled)
* **Column (12 numbers in Col 1, 2, or 3):** `2:1`
* **Dozen (`1–12`, `13–24`, `25–36`):** `2:1`
* **Red / Black:** `1:1`
* **Even / Odd:** `1:1`
* **Low (`1–18`) / High (`19–36`):** `1:1`

## 5. Optional European Table Rules
* **La Partage:** If enabled and ball lands on `0`, even-money outside bets (`Red/Black`, `Even/Odd`, `1–18/19–36`) return **50% of the stake** instead of losing completely.

## 6. Game State Machine & Edge Cases
1. `BETTING_OPEN`: Validate `bet_amount >= table_min`, `bet_amount <= table_max`, and `total_bets <= player_balance`.
2. `NO_MORE_BETS`: Lock bet mutations; generate winning pocket via cryptographically secure RNG (`crypto.getRandomValues` or `secrets`).
3. `SPINNING`: Animate wheel/ball to target pocket index.
4. `SETTLEMENT`: Evaluate every active bet independently against `winning_pocket`, credit `stake + (stake * payout_ratio)` for winners, clear board, transition to `BETTING_OPEN`.
