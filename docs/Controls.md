# Controls

The game plays on a keyboard, on a gamepad (any pad the browser reports with the standard mapping: Xbox, PlayStation,
Switch Pro and most others) or on the on-screen controls (`MobileControls.vue`). All three can be used at once.

## Bindings

| Action | Keyboard | Gamepad | Where |
|---|---|---|---|
| Move / menu cursor | Arrow keys | D-pad (12–15) or left stick | everywhere |
| Confirm / interact | Z | A (0) | everywhere |
| Cancel | X, Escape | B (1) | everywhere |
| Run (hold) | X, C | B (1) | overworld |
| Pause menu | Enter | Start (9) | overworld; the title screen takes it as confirm |
| Registered key item | Backspace | Select (8) | overworld |

The battle scene (battle-pr's `InputController`) uses its own keys as well: WASD for the cursor, Enter and Space to
confirm, Backspace to cancel (see battle-pr `docs/UI.md` "Input"). On the pad it uses the same buttons as the table.

**Stick.** The left stick counts once it leans past 0.5. In the overworld its two axes act like two held d-pad
directions, the same as holding two arrow keys. In battle menus only its stronger axis counts.

**Hold-repeat.** A held direction moves a menu cursor again after 400 ms, then every 80 ms. This applies in the pause
menu (OverworldUI) and in every battle menu (`PAD_REPEAT_DELAY` / `PAD_REPEAT_RATE`). In battle, a stick held
exactly on a d-pad direction doesn't move the cursor twice.

## How it is wired

- **Overworld, pause menu, text boxes, prompts, PC, shops:** `src/utilities/InputManager.js`, one singleton made with
  `createInputManager(scene)`. Read it with `getInputManager()` through `isDown(action)` (polled each frame) or
  `on(action, cb)` (events). Pad buttons come from `GAMEPAD_BUTTON_BINDINGS` and keys from `DEFAULT_BINDINGS`. It reads
  every connected pad. A hold is tracked per source (a pad button or a stick), so the action is released only when
  the last source lets go. Unplugging a pad releases what that pad held. `getKeybindLabel(action)` shows the key or
  the button name (`A`, `B`, `Start`, `Select`) for whichever device was used last.
- **Who owns it:** a Phaser scene drops its keyboard and gamepad listeners when it shuts down, so the InputManager is
  bound to a scene that keeps running. Preload makes the first one and OverworldUI makes its own. The title screen
  makes its own as well, because it is reached (F1, or the start of the game) after the scene that owned the previous
  one has stopped.
- **Battles:** the battle scene runs its own `InputController` (keyboard, pad and `input:action` from MobileControls).
  OverworldUI keeps running underneath with `player_input` off, so pad presses during a battle don't open the pause
  menu or move the player.
- **Gamepad plugin:** `input: { gamepad: true }` in the game config (`src/data/config.js`). The browser reports a pad
  only after one of its buttons is pressed while the page has focus.

## Keyboard-only (debug)

| Key | Does |
|---|---|
| F1 | back to the title screen (OverworldUI) |
| Space | 10× game speed toggle (OverworldUI, temporary) |
| F | Flash in a dark area, when `has_flash` is set (`Darkness.js`, a stand-in until the field-move menu exists) |

## Tests

- `src/utilities/InputManager.test.js`: the pad bindings and labels, a second pad's stick, stick and d-pad holds that
  overlap, unplugging a pad, and switching back to keyboard labels.
- `e2e/gamepad.spec.js`: the game played with a virtual pad only. It covers walking with the d-pad and the stick,
  Start and B on the pause menu, Select for the registered item, a wild battle won on the pad (the overworld stays
  shut while it runs), and the title screen's menus after F1. The fixtures are in [E2E.md](E2E.md) "Gamepad".
- battle-pr: `src/scenes/input/InputController.test.js` (the stick, repeat, several pads) and `e2e/scenes.spec.js`
  (a battle and an evolution on a virtual pad).
