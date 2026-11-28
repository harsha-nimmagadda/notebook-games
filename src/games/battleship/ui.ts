/**
 * Battleship: pen-on-graph-paper canvas UI.
 * Supports drag-to-place, tap to rotate, random fleet, and ready in placement phase.
 * Supports side-by-side or mobile toggle between my fleet and target boards.
 */
import { PaperCanvas } from '../../paper/canvas';
import {
  HAND_FONT,
  PENCIL,
  PENCIL_LIGHT,
  RULE,
  penColor,
  penCross,
  penDot,
  penHatch,
  penLine,
  penSoft,
  penText,
} from '../../paper/pen';
import { button } from '../../ui/widgets';
import type { GameUI, Seat, UICtx } from '../types';
import {
  canPlaceShip,
  generateRandomFleet,
  getFleetSpec,
  getShipCells,
  validateFleet,
  type BSAction,
  type BSSettings,
  type BSView,
  type PlacedShip,
  type ShotRecord,
} from './engine';

export function createUI(ctx: UICtx<BSAction, BSSettings>): GameUI<BSView> {
  let view: BSView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;

  // Selected opponent for shooting in 3-4 players
  let activeOpponentSeat: Seat = -1;
  // Mobile view toggle: 'mine' | 'target'
  let mobileTab: 'mine' | 'target' = 'mine';

  // Placement local state
  let draftFleet: PlacedShip[] | null = null;
  let selectedShipId: number | null = null;
  let isDragging = false;
  let dragShipId: number | null = null;
  let dragOffsetR = 0;
  let dragOffsetC = 0;
  let hoverCell: { r: number; c: number } | null = null;
  let placementValid = false;
  /** Seat the current draft belongs to (pass & play: never show one seat's draft to another). */
  let draftOwner: Seat | null = null;
  let dragStart: { r: number; c: number } | null = null;
  let tapRotate = false;
  let capturedPointer: number | null = null;
  const editable = (): boolean => !!view && view.phase === 'placement' && canAct && !!view.myFleet && !view.myFleet.ready;

  // Sound tracking
  let lastHandledMove = -1;

  // DOM elements
  const wrap = document.createElement('div');
  wrap.className = 'bs-container';
  wrap.style.cssText = `
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    width: 100%;
    height: 100%;
    user-select: none;
    -webkit-user-select: none;
    position: relative;
    box-sizing: border-box;
    padding: 6px;
    gap: 6px;
  `;

  // Top control bar (mobile toggle, opponent selector, feedback, buttons)
  const bar = document.createElement('div');
  bar.className = 'bs-bar';
  bar.style.cssText = `
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 8px;
    min-height: 38px;
    background: rgba(255, 255, 255, 0.7);
    border-radius: 8px;
    border: 1px solid ${PENCIL_LIGHT};
  `;

  const leftControls = document.createElement('div');
  leftControls.style.cssText = 'display: flex; align-items: center; gap: 8px; flex-wrap: wrap;';

  const feedbackText = document.createElement('div');
  feedbackText.style.cssText = `
    font-family: ${HAND_FONT};
    font-size: 19px;
    font-weight: bold;
    color: ${PENCIL};
    padding: 2px 6px;
  `;

  const rightControls = document.createElement('div');
  rightControls.style.cssText = 'display: flex; align-items: center; gap: 8px;';

  bar.append(leftControls, feedbackText, rightControls);

  const canvasBox = document.createElement('div');
  canvasBox.style.cssText = 'flex: 1; min-height: 0; position: relative; width: 100%;';

  wrap.append(bar, canvasBox);
  ctx.mount.append(wrap);

  // Layout calculation
  interface BoardLayout {
    left: number;
    top: number;
    size: number;
    cell: number;
    gridSize: number;
    labelOffset: number;
  }

  const getLayouts = (w: number, h: number, v: BSView): { myBoard: BoardLayout | null; oppBoard: BoardLayout | null } => {
    const isWide = w >= 740;
    const gSize = v.gridSize;
    const labelPad = 26; // space for A-J and 1-10 labels

    if (v.phase === 'placement') {
      // In placement, only need one large board
      const avail = Math.min(w - labelPad - 20, h - labelPad - 20);
      const bSize = Math.max(160, avail);
      const cell = bSize / gSize;
      const left = (w - bSize - labelPad) / 2 + labelPad;
      const top = (h - bSize - labelPad) / 2 + labelPad;
      return {
        myBoard: { left, top, size: bSize, cell, gridSize: gSize, labelOffset: labelPad },
        oppBoard: null,
      };
    }

    if (isWide) {
      // Side by side boards
      const maxW = (w - labelPad * 2 - 40) / 2;
      const maxH = h - labelPad - 20;
      const bSize = Math.max(140, Math.min(maxW, maxH));
      const cell = bSize / gSize;
      const totalWidth = bSize * 2 + labelPad * 2 + 30;
      const startX = Math.max(labelPad, (w - totalWidth) / 2 + labelPad);
      const startY = (h - bSize - labelPad) / 2 + labelPad;

      return {
        myBoard: { left: startX, top: startY, size: bSize, cell, gridSize: gSize, labelOffset: labelPad },
        oppBoard: { left: startX + bSize + labelPad + 30, top: startY, size: bSize, cell, gridSize: gSize, labelOffset: labelPad },
      };
    }

    // Narrow screen (mobile toggle)
    const avail = Math.min(w - labelPad - 16, h - labelPad - 16);
    const bSize = Math.max(140, avail);
    const cell = bSize / gSize;
    const left = (w - bSize - labelPad) / 2 + labelPad;
    const top = (h - bSize - labelPad) / 2 + labelPad;

    if (mobileTab === 'mine') {
      return {
        myBoard: { left, top, size: bSize, cell, gridSize: gSize, labelOffset: labelPad },
        oppBoard: null,
      };
    } else {
      return {
        myBoard: null,
        oppBoard: { left, top, size: bSize, cell, gridSize: gSize, labelOffset: labelPad },
      };
    }
  };

  // Helper: pixel to cell
  const pixelToCell = (b: BoardLayout, px: number, py: number): { r: number; c: number } | null => {
    if (px < b.left || px >= b.left + b.size || py < b.top || py >= b.top + b.size) return null;
    const c = Math.floor((px - b.left) / b.cell);
    const r = Math.floor((py - b.top) / b.cell);
    if (r >= 0 && r < b.gridSize && c >= 0 && c < b.gridSize) {
      return { r, c };
    }
    return null;
  };

  // Drawing routines
  const drawGrid = (g: CanvasRenderingContext2D, b: BoardLayout, title: string, color: string) => {
    const { left, top, size, cell, gridSize, labelOffset } = b;

    // Title above board
    penText(g, title, left + size / 2, top - labelOffset + 8, {
      size: 18,
      color,
      align: 'center',
      baseline: 'bottom',
    });

    // Column labels (A..J)
    for (let c = 0; c < gridSize; c++) {
      const letter = String.fromCharCode(65 + c);
      penText(g, letter, left + c * cell + cell / 2, top - 10, {
        size: Math.max(12, cell * 0.45),
        color: PENCIL,
        align: 'center',
        baseline: 'middle',
      });
    }

    // Row labels (1..10)
    for (let r = 0; r < gridSize; r++) {
      const num = String(r + 1);
      penText(g, num, left - 12, top + r * cell + cell / 2, {
        size: Math.max(12, cell * 0.45),
        color: PENCIL,
        align: 'center',
        baseline: 'middle',
      });
    }

    // Graph paper background fill
    g.save();
    g.fillStyle = 'rgba(255, 255, 255, 0.85)';
    g.fillRect(left, top, size, size);
    g.restore();

    // Grid lines (ruled style)
    for (let i = 0; i <= gridSize; i++) {
      const p = i * cell;
      // Horizontal
      penLine(g, left, top + p, left + size, top + p, {
        color: RULE,
        width: i === 0 || i === gridSize ? 2.2 : 1.2,
        wobble: 0.5,
      });
      // Vertical
      penLine(g, left + p, top, left + p, top + size, {
        color: RULE,
        width: i === 0 || i === gridSize ? 2.2 : 1.2,
        wobble: 0.5,
      });
    }
  };

  const drawShipCapsule = (
    g: CanvasRenderingContext2D,
    b: BoardLayout,
    ship: PlacedShip,
    color: string,
    softColor: string,
    sunk: boolean,
    selected: boolean,
  ) => {
    const pad = Math.max(2, b.cell * 0.12);
    const x = b.left + ship.col * b.cell + pad;
    const y = b.top + ship.row * b.cell + pad;
    const w = (ship.horizontal ? ship.size * b.cell : b.cell) - pad * 2;
    const h = (ship.horizontal ? b.cell : ship.size * b.cell) - pad * 2;
    const rad = Math.min(w, h) / 2;

    g.save();
    g.beginPath();
    g.roundRect(x, y, w, h, rad);

    // Fill soft background
    g.fillStyle = selected ? 'rgba(255, 235, 59, 0.4)' : softColor;
    g.fill();

    // Capsule outline
    g.strokeStyle = selected ? '#eab308' : color;
    g.lineWidth = selected ? 3.5 : 2.4;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.stroke();
    g.restore();

    // Scribble over if sunk
    if (sunk) {
      penHatch(g, x, y, w, h, {
        color,
        density: Math.max(4, b.cell / 6),
        width: 1.8,
        alpha: 0.65,
      });
    }
  };

  const drawShots = (g: CanvasRenderingContext2D, b: BoardLayout, shots: readonly ShotRecord[]) => {
    for (const sh of shots) {
      const cx = b.left + sh.col * b.cell + b.cell / 2;
      const cy = b.top + sh.row * b.cell + b.cell / 2;
      const ink = penColor(sh.shooter);

      if (sh.hit) {
        // Red / shooter ink cross
        penCross(g, cx, cy, b.cell * 0.35, { color: ink, width: 2.8 });
      } else {
        // Dot for miss
        penDot(g, cx, cy, Math.max(2.5, b.cell * 0.12), PENCIL);
      }
    }
  };

  // Main draw loop
  const draw = (g: CanvasRenderingContext2D, w: number, h: number) => {
    const v = view;
    if (!v) return;

    const { myBoard, oppBoard } = getLayouts(w, h, v);

    // 1. Placement phase
    if (v.phase === 'placement' && myBoard) {
      const seat = viewer ?? 0;
      drawGrid(g, myBoard, 'Place Your Fleet', penColor(seat));

      // Draw draft fleet or actual fleet
      const fleetToDraw = draftFleet ?? v.myFleet?.ships ?? [];
      for (const ship of fleetToDraw) {
        const isSel = selectedShipId === ship.id;
        drawShipCapsule(g, myBoard, ship, penColor(seat), penSoft(seat), false, isSel);
      }

      // Draw hover ghost if dragging or selected
      if (hoverCell && selectedShipId !== null && isDragging) {
        const activeShip = fleetToDraw.find((s) => s.id === selectedShipId);
        if (activeShip) {
          const targetR = hoverCell.r - dragOffsetR;
          const targetC = hoverCell.c - dragOffsetC;
          const ghostShip: PlacedShip = {
            ...activeShip,
            row: targetR,
            col: targetC,
          };
          const valid = canPlaceShip(ghostShip, fleetToDraw, v.gridSize, v.allowTouch);
          drawShipCapsule(
            g,
            myBoard,
            ghostShip,
            valid ? penColor(seat) : '#ef4444',
            valid ? 'rgba(34, 197, 94, 0.25)' : 'rgba(239, 68, 68, 0.25)',
            false,
            true,
          );
        }
      }
      return;
    }

    // 2. Battle / Over phase
    const mySeat = viewer ?? (v.phase === 'over' ? 0 : 0);
    const myFleet = v.myFleet ?? (v.allFleets ? v.allFleets[mySeat] : null);

    // Draw My Board
    if (myBoard && myFleet) {
      const myName = ctx.players[myFleet.seat]?.name ?? `Player ${myFleet.seat + 1}`;
      const title = `${myName}'s Fleet (${myFleet.eliminated ? 'Defeated' : 'Afloat'})`;
      drawGrid(g, myBoard, title, penColor(myFleet.seat));

      // Draw all my ships
      for (const ship of myFleet.ships) {
        const cells = getShipCells(ship);
        const isSunk = cells.every((c) => myFleet.shotsReceived.some((sh) => sh.hit && sh.row === c.row && sh.col === c.col));
        drawShipCapsule(g, myBoard, ship, penColor(myFleet.seat), penSoft(myFleet.seat), isSunk, false);
      }

      // Draw shots received by me
      drawShots(g, myBoard, myFleet.shotsReceived);
    }

    // Draw Opponent Board
    if (oppBoard) {
      const opp = v.opponents.find((o) => o.seat === activeOpponentSeat) ?? v.opponents[0];
      if (opp) {
        const oppName = ctx.players[opp.seat]?.name ?? `Player ${opp.seat + 1}`;
        const title = `Target: ${oppName} (${opp.eliminated ? 'Defeated' : `${opp.shipsAfloat} ships afloat`})`;
        drawGrid(g, oppBoard, title, penColor(opp.seat));

        // Draw sunk ships of opponent
        for (const ship of opp.sunkShips) {
          drawShipCapsule(g, oppBoard, ship, penColor(opp.seat), penSoft(opp.seat), true, false);
        }

        // In omniscient / over view: draw remaining ships too
        if (v.phase === 'over' && v.allFleets) {
          const fullOppFleet = v.allFleets[opp.seat];
          if (fullOppFleet) {
            for (const ship of fullOppFleet.ships) {
              const alreadyDrawn = opp.sunkShips.some((s) => s.id === ship.id);
              if (!alreadyDrawn) {
                drawShipCapsule(g, oppBoard, ship, penColor(opp.seat), penSoft(opp.seat), false, false);
              }
            }
          }
        }

        // Draw shots on this opponent
        drawShots(g, oppBoard, opp.shotsReceived);

        // Hover reticle if canAct and alive opponent
        if (canAct && !opp.eliminated && hoverCell && v.turn === viewer) {
          const alreadyShot = opp.shotsReceived.some((sh) => sh.row === hoverCell!.r && sh.col === hoverCell!.c);
          if (!alreadyShot) {
            const cx = oppBoard.left + hoverCell.c * oppBoard.cell + oppBoard.cell / 2;
            const cy = oppBoard.top + hoverCell.r * oppBoard.cell + oppBoard.cell / 2;
            penCross(g, cx, cy, oppBoard.cell * 0.35, {
              color: penColor(viewer ?? 0),
              width: 1.8,
              alpha: 0.5,
            });
          }
        }
      }
    }
  };

  const pc = new PaperCanvas(canvasBox, draw);

  // Rebuild HTML controls bar (buttons, tabs, feedback)
  const syncBarControls = () => {
    leftControls.replaceChildren();
    rightControls.replaceChildren();

    if (!view) return;
    const v = view;
    const isWide = pc.w >= 740;

    // Feedback message
    if (v.lastFeedback) {
      const fb = v.lastFeedback;
      const shooterName = ctx.players[fb.shooter]?.name ?? `Player ${fb.shooter + 1}`;
      const targetName = ctx.players[fb.target]?.name ?? `Player ${fb.target + 1}`;

      if (fb.sunkShipName) {
        feedbackText.textContent =
          fb.shooter === viewer
            ? `💥 You sank ${targetName}'s ${fb.sunkShipName}!`
            : `💥 ${shooterName} sank ${targetName}'s ${fb.sunkShipName}!`;
        feedbackText.style.color = '#b91c1c';
      } else if (fb.eliminatedSeat !== undefined) {
        feedbackText.textContent = `💀 ${targetName} was eliminated!`;
        feedbackText.style.color = '#7f1d1d';
      } else if (fb.hit) {
        feedbackText.textContent = fb.shooter === viewer ? '🎯 Hit!' : `🎯 ${shooterName} scored a hit on ${targetName}!`;
        feedbackText.style.color = '#15803d';
      } else {
        feedbackText.textContent = fb.shooter === viewer ? '💦 Miss!' : `💦 ${shooterName} missed.`;
        feedbackText.style.color = PENCIL;
      }
    } else {
      feedbackText.textContent = '';
    }

    // 1. Placement phase controls
    if (v.phase === 'placement') {
      const rotateBtn = button('Rotate (R)', () => {
        if (editable() && selectedShipId !== null && draftFleet) {
          const idx = draftFleet.findIndex((s) => s.id === selectedShipId);
          if (idx >= 0) {
            const ship = draftFleet[idx]!;
            const newHoriz = !ship.horizontal;
            const newShip: PlacedShip = { ...ship, horizontal: newHoriz };
            if (canPlaceShip(newShip, draftFleet, v.gridSize, v.allowTouch)) {
              draftFleet[idx] = newShip;
              placementValid = validateFleet(draftFleet, v.gridSize, v.allowTouch);
              pc.redraw();
            }
          }
        }
      });
      rotateBtn.title = 'Tap ship or press R to rotate';

      const randBtn = button('Random Fleet', () => {
        if (!editable()) return;
        draftFleet = generateRandomFleet(v.gridSize, v.allowTouch, { int: (n) => Math.floor(Math.random() * n) });
        selectedShipId = null;
        placementValid = validateFleet(draftFleet, v.gridSize, v.allowTouch);
        syncBarControls();
        pc.redraw();
      });

      const readyBtn = button('Ready', () => {
        if (editable() && draftFleet && validateFleet(draftFleet, v.gridSize, v.allowTouch)) {
          ctx.sound('start');
          ctx.act({ type: 'ready', fleet: draftFleet });
        }
      });
      const canEdit = editable();
      randBtn.disabled = !canEdit;
      rotateBtn.disabled = !canEdit;
      readyBtn.disabled = !placementValid || !canEdit;
      if (v.myFleet?.ready) readyBtn.textContent = 'Waiting for others…';
      if (placementValid && canEdit) {
        readyBtn.style.background = '#15803d';
        readyBtn.style.color = '#ffffff';
      }

      leftControls.append(randBtn, rotateBtn);
      rightControls.append(readyBtn);
      return;
    }

    // 2. Battle phase controls
    // Mobile screen toggle: [My Fleet] / [Attack Target]
    if (!isWide && v.opponents.length > 0) {
      const myFleetBtn = button('My Fleet', () => {
        mobileTab = 'mine';
        syncBarControls();
        pc.redraw();
      });
      const targetBtn = button('Attack Target', () => {
        mobileTab = 'target';
        syncBarControls();
        pc.redraw();
      });

      if (mobileTab === 'mine') {
        myFleetBtn.style.fontWeight = 'bold';
        myFleetBtn.style.borderColor = PENCIL;
      } else {
        targetBtn.style.fontWeight = 'bold';
        targetBtn.style.borderColor = PENCIL;
      }

      leftControls.append(myFleetBtn, targetBtn);
    }

    // Opponent selector for 3-4 players
    if (v.opponents.length > 1) {
      const oppTabs = document.createElement('div');
      oppTabs.style.cssText = 'display: flex; gap: 4px; align-items: center;';
      const label = document.createElement('span');
      label.textContent = 'Target: ';
      label.style.fontFamily = HAND_FONT;
      label.style.fontSize = '16px';
      oppTabs.append(label);

      for (const opp of v.opponents) {
        const pName = ctx.players[opp.seat]?.name ?? `Player ${opp.seat + 1}`;
        const isCurrent = opp.seat === activeOpponentSeat;
        const b = button(`${pName}${opp.eliminated ? ' (💀)' : ''}`, () => {
          activeOpponentSeat = opp.seat;
          if (!isWide) mobileTab = 'target';
          syncBarControls();
          pc.redraw();
        });
        b.style.fontSize = '14px';
        b.style.padding = '2px 8px';
        if (isCurrent) {
          b.style.background = penSoft(opp.seat);
          b.style.borderColor = penColor(opp.seat);
          b.style.fontWeight = 'bold';
        }
        if (opp.eliminated) {
          b.style.opacity = '0.6';
        }
        oppTabs.append(b);
      }
      leftControls.append(oppTabs);
    }
  };

  // Interaction handlers
  const onPointerDown = (e: PointerEvent) => {
    if (!view) return;
    const p = pc.point(e);
    const { myBoard, oppBoard } = getLayouts(pc.w, pc.h, view);

    // Placement interactions
    if (view.phase === 'placement' && myBoard) {
      if (!editable()) return;
      const cell = pixelToCell(myBoard, p.x, p.y);
      if (!cell || !draftFleet) return;

      // Find ship at this cell
      const clickedShip = draftFleet.find((s) => {
        const cells = getShipCells(s);
        return cells.some((c) => c.row === cell.r && c.col === cell.c);
      });

      if (clickedShip) {
        // Tapping an already selected ship (without dragging) rotates it; see onPointerUp.
        tapRotate = selectedShipId === clickedShip.id;
        selectedShipId = clickedShip.id;
        isDragging = true;
        dragShipId = clickedShip.id;
        dragStart = cell;
        dragOffsetR = cell.r - clickedShip.row;
        dragOffsetC = cell.c - clickedShip.col;
        hoverCell = cell;
        try {
          pc.canvas.setPointerCapture(e.pointerId);
          capturedPointer = e.pointerId;
        } catch {
          /* synthetic events have no active pointer */
        }
        syncBarControls();
        pc.redraw();
      } else if (selectedShipId !== null) {
        // Clicked on empty cell with selected ship: move ship anchor there!
        const idx = draftFleet.findIndex((s) => s.id === selectedShipId);
        if (idx >= 0) {
          const ship = draftFleet[idx]!;
          const candidate: PlacedShip = { ...ship, row: cell.r, col: cell.c };
          if (canPlaceShip(candidate, draftFleet, view.gridSize, view.allowTouch)) {
            draftFleet[idx] = candidate;
            placementValid = validateFleet(draftFleet, view.gridSize, view.allowTouch);
            syncBarControls();
            pc.redraw();
          }
        }
      }
      return;
    }

    // Battle phase shooting
    if (view.phase === 'battle' && canAct && oppBoard && view.turn === viewer) {
      const cell = pixelToCell(oppBoard, p.x, p.y);
      if (!cell) return;

      const opp = view.opponents.find((o) => o.seat === activeOpponentSeat);
      if (!opp || opp.eliminated) return;

      const alreadyShot = opp.shotsReceived.some((sh) => sh.row === cell.r && sh.col === cell.c);
      if (!alreadyShot) {
        ctx.act({
          type: 'shoot',
          target: opp.seat,
          row: cell.r,
          col: cell.c,
        });
      }
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!view) return;
    const p = pc.point(e);
    const { myBoard, oppBoard } = getLayouts(pc.w, pc.h, view);

    if (view.phase === 'placement' && myBoard) {
      const cell = pixelToCell(myBoard, p.x, p.y);
      if (cell?.r !== hoverCell?.r || cell?.c !== hoverCell?.c) {
        hoverCell = cell;
        pc.redraw();
      }
      return;
    }

    if (view.phase === 'battle' && oppBoard) {
      const cell = pixelToCell(oppBoard, p.x, p.y);
      if (cell?.r !== hoverCell?.r || cell?.c !== hoverCell?.c) {
        hoverCell = cell;
        pc.redraw();
      }
    }
  };

  const endDrag = () => {
    if (capturedPointer !== null) {
      try {
        pc.canvas.releasePointerCapture(capturedPointer);
      } catch {
        /* already released */
      }
      capturedPointer = null;
    }
    isDragging = false;
    dragShipId = null;
    dragStart = null;
    tapRotate = false;
  };

  const onPointerCancel = () => {
    endDrag();
    pc.redraw();
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!view) return;
    if (view.phase === 'placement' && isDragging && dragShipId !== null && draftFleet && editable()) {
      const p = pc.point(e);
      const { myBoard } = getLayouts(pc.w, pc.h, view);
      if (myBoard) {
        const cell = pixelToCell(myBoard, p.x, p.y);
        if (cell && tapRotate && dragStart && cell.r === dragStart.r && cell.c === dragStart.c) {
          const idx = draftFleet.findIndex((s) => s.id === dragShipId);
          if (idx >= 0) {
            const candidate: PlacedShip = { ...draftFleet[idx]!, horizontal: !draftFleet[idx]!.horizontal };
            if (canPlaceShip(candidate, draftFleet, view.gridSize, view.allowTouch)) {
              draftFleet[idx] = candidate;
              placementValid = validateFleet(draftFleet, view.gridSize, view.allowTouch);
              syncBarControls();
            }
          }
        } else if (cell) {
          const idx = draftFleet.findIndex((s) => s.id === dragShipId);
          if (idx >= 0) {
            const ship = draftFleet[idx]!;
            const targetR = cell.r - dragOffsetR;
            const targetC = cell.c - dragOffsetC;
            const candidate: PlacedShip = { ...ship, row: targetR, col: targetC };
            if (canPlaceShip(candidate, draftFleet, view.gridSize, view.allowTouch)) {
              draftFleet[idx] = candidate;
              placementValid = validateFleet(draftFleet, view.gridSize, view.allowTouch);
              syncBarControls();
            }
          }
        }
      }
      endDrag();
      pc.redraw();
    } else if (isDragging) {
      endDrag();
    }
  };

  // Keyboard shortcut: R to rotate selected ship
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'r' || e.key === 'R') {
      if (editable() && selectedShipId !== null && draftFleet) {
        const idx = draftFleet.findIndex((s) => s.id === selectedShipId);
        if (idx >= 0) {
          const ship = draftFleet[idx]!;
          const newHoriz = !ship.horizontal;
          const candidate: PlacedShip = { ...ship, horizontal: newHoriz };
          if (canPlaceShip(candidate, draftFleet, view!.gridSize, view!.allowTouch)) {
            draftFleet[idx] = candidate;
            placementValid = validateFleet(draftFleet, view!.gridSize, view!.allowTouch);
            syncBarControls();
            pc.redraw();
          }
        }
      }
    }
  };

  pc.canvas.addEventListener('pointerdown', onPointerDown);
  pc.canvas.addEventListener('pointermove', onPointerMove);
  pc.canvas.addEventListener('pointerup', onPointerUp);
  pc.canvas.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('keydown', onKeyDown);

  return {
    update(v, who, act) {
      const prev: BSView | null = view;
      const isNewMatch =
        !prev || prev.gridSize !== v.gridSize || v.moves < prev.moves || draftOwner !== who || prev.phase !== v.phase;
      view = v;
      viewer = who;
      canAct = act;

      // Handle sounds
      if (v.moves > lastHandledMove && lastHandledMove >= 0 && v.lastFeedback) {
        if (v.lastFeedback.sunkShipName) {
          ctx.sound('claim');
        } else if (v.lastFeedback.hit) {
          ctx.sound('hit');
        } else {
          ctx.sound('miss');
        }
      }
      lastHandledMove = v.moves;

      if (isNewMatch) {
        endDrag();
        selectedShipId = null;
        hoverCell = null;
        draftFleet = null;
        draftOwner = null;
      }
      if (v.phase !== 'placement') {
        draftFleet = null;
        draftOwner = null;
      }

      // Initialize placement draft if starting fresh
      if (v.phase === 'placement' && (isNewMatch || !draftFleet)) {
        if (v.myFleet && v.myFleet.ships.length === getFleetSpec(v.gridSize).length) {
          draftFleet = v.myFleet.ships.map((s) => ({ ...s }));
        } else {
          draftFleet = generateRandomFleet(v.gridSize, v.allowTouch, { int: (n) => Math.floor(Math.random() * n) });
        }
        placementValid = validateFleet(draftFleet, v.gridSize, v.allowTouch);
        draftOwner = who;
      }

      // If activeOpponentSeat is invalid or eliminated, switch to first living opponent
      const livingOpponents = v.opponents.filter((o) => !o.eliminated);
      if (livingOpponents.length > 0) {
        if (activeOpponentSeat === -1 || !v.opponents.some((o) => o.seat === activeOpponentSeat && !o.eliminated)) {
          activeOpponentSeat = livingOpponents[0]!.seat;
        }
      } else if (v.opponents.length > 0) {
        activeOpponentSeat = v.opponents[0]!.seat;
      }

      // On mobile: default tab to target if it's my turn to attack
      if (pc.w < 740 && v.phase === 'battle' && act && who === v.turn) {
        mobileTab = 'target';
      }

      syncBarControls();
      pc.redraw();
    },

    destroy() {
      pc.canvas.removeEventListener('pointerdown', onPointerDown);
      pc.canvas.removeEventListener('pointermove', onPointerMove);
      pc.canvas.removeEventListener('pointerup', onPointerUp);
      pc.canvas.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      pc.destroy();
      wrap.remove();
    },
  };
}
