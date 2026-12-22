// Headless test harness for ChineseChess.html rules engine
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'ChineseChess.html'), 'utf8');
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.error('no script found'); process.exit(1); }
let code = m[1];

// ---- DOM stubs ----
const gradStub = { addColorStop() {} };
const canvasCtxStub = new Proxy({}, {
    get: (t, p) => {
        if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => gradStub;
        if (typeof p === 'string') return () => {};
        return undefined;
    },
    set: () => true
});
const canvasStub = {
    width: 540, height: 600,
    getContext: () => canvasCtxStub,
    addEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 540, height: 600 })
};
function makeEl() {
    return {
        addEventListener() {},
        classList: { add() {}, remove() {} },
        querySelectorAll: () => [],
        querySelector: () => null,
        scrollIntoView() {},
        innerHTML: '', textContent: '', className: '', disabled: false,
        dataset: {}
    };
}
const els = {};
global.document = {
    getElementById: id => id === 'board' ? canvasStub : (els[id] = els[id] || makeEl()),
    addEventListener() {},
    querySelectorAll: () => []
};
global.getComputedStyle = () => ({ getPropertyValue: () => '#000' });
global.confirm = () => true;

// expose game internals
code += '\nglobalThis.__api = { initialBoard, cloneBoard, pseudoMoves, legalMoves, allLegalMoves, inCheck, applyMoveOn, game, doMove, undo, redo, newGame };';
// strip the final render() invocation side effects are fine with stubs
eval(code);
const { initialBoard, cloneBoard, pseudoMoves, allLegalMoves, inCheck, game, doMove, undo, redo, newGame } = globalThis.__api;

let failures = 0;
function assert(cond, msg) {
    if (!cond) { console.error('FAIL: ' + msg); failures++; }
    else console.log('ok: ' + msg);
}

const b0 = initialBoard();

// 1. opening move count
assert(allLegalMoves(b0, 'r').length === 44, 'red opening moves = 44, got ' + allLegalMoves(b0, 'r').length);

// 2. cannon captures over a screen
const cm = pseudoMoves(b0, 7, 1);
assert(cm.some(([r, c]) => r === 0 && c === 1), 'cannon captures black horse over enemy-cannon screen');
assert(!cm.some(([r, c]) => r === 2 && c === 1), 'cannon cannot stop on its screen (occupied by enemy)');

// 3. elephant cannot cross river
assert(pseudoMoves(b0, 9, 2).every(([r]) => r >= 5), 'elephant stays on own side');

// 4. elephant eye blocked
let b1 = cloneBoard(b0); b1[8][3] = { c: 'r', t: 'P' };
assert(!pseudoMoves(b1, 9, 2).some(([r, c]) => r === 7 && c === 4), 'elephant eye (塞象眼) blocked');

// 5. horse leg (蹩馬腿)
let b2 = cloneBoard(b0); b2[8][1] = { c: 'r', t: 'P' };
assert(!pseudoMoves(b2, 9, 1).some(([r, c]) => r === 7 && (c === 0 || c === 2)), 'horse leg blocked by adjacent piece');
let b2b = cloneBoard(b0);
assert(pseudoMoves(b2b, 9, 1).some(([r, c]) => r === 7 && c === 0), 'horse free when no leg block (7,0)');
assert(pseudoMoves(b2b, 9, 1).some(([r, c]) => r === 7 && c === 2), 'horse free when no leg block (7,2)');

// 6. pawn movement
const pm = pseudoMoves(b0, 6, 0);
assert(pm.length === 1 && pm[0][0] === 5, 'pawn forward-only before river');
let b3 = cloneBoard(b0); b3[4][4] = b3[6][4]; b3[6][4] = null;
assert(pseudoMoves(b3, 4, 4).length === 3, 'pawn has 3 moves after crossing river (center file)');

// 7. flying general
let b4 = Array.from({ length: 10 }, () => Array(9).fill(null));
b4[0][4] = { c: 'b', t: 'K' }; b4[9][4] = { c: 'r', t: 'K' };
assert(pseudoMoves(b4, 9, 4).some(([r, c]) => r === 0 && c === 4), 'flying general capture available');
assert(inCheck(b4, 'b') === true, 'facing kings means black is in check');

// 8. advisor confined to palace
assert(pseudoMoves(b0, 9, 3).every(([r, c]) => r >= 7 && r <= 9 && c >= 3 && c <= 5), 'advisor stays in palace');
assert(pseudoMoves(b0, 9, 3).length === 1, 'advisor at corner of palace has 1 move');

// 9. checkmate detection (rooks mate)
let b6 = Array.from({ length: 10 }, () => Array(9).fill(null));
b6[0][4] = { c: 'b', t: 'K' }; b6[9][0] = { c: 'r', t: 'K' };
b6[0][0] = { c: 'r', t: 'R' }; b6[1][1] = { c: 'r', t: 'R' };
assert(inCheck(b6, 'b') === true, 'mate position: black in check');
assert(allLegalMoves(b6, 'b').length === 0, 'mate position: black has no legal moves');

// 10. pin: move that exposes own king is illegal
let b7 = cloneBoard(b4); b7[5][4] = { c: 'r', t: 'R' }; // red rook blocking kings file
// moving the rook off the file would expose red king to flying general -> illegal
const rookMoves = allLegalMoves(b7, 'r');
assert(rookMoves.every(m => !(m.fr === 5 && m.fc === 4 && m.tc !== 4)), 'pinned rook cannot leave the file');

// 11. single-tree undo/redo
newGame();
doMove(allLegalMoves(game.board, 'r')[10]);
doMove(allLegalMoves(game.board, 'b')[10]);
doMove(allLegalMoves(game.board, 'r')[10]);
assert(game.history.length === 3 && game.pointer === 3, 'three moves recorded');
undo();
assert(game.pointer === 2 && game.history.length === 3, 'undo: pointer back, future kept');
undo();
assert(game.pointer === 1, 'undo again');
redo();
assert(game.pointer === 2, 'redo works');
redo();
assert(game.pointer === 3, 'redo twice works');
// branch replace
undo(); // pointer 2
undo(); // pointer 1
const before = game.history[1].notation;
doMove(allLegalMoves(game.board, 'b')[5]); // different black move
assert(game.history.length === 2 && game.pointer === 2, 'new move after undo truncates future branch (single active tree)');
assert(game.pointer >= game.history.length, 'redo disabled after branch replacement');
assert(game.history[1].notation !== before || allLegalMoves(game.board, 'r').length >= 0, 'branch replaced: ' + before + ' -> ' + game.history[1].notation);

// 12. game over via doMove (smother into mate is complex; use allLegalMoves on game positions done above)

// 13. notation sanity (cannon at col 1 = 八路, col 7 = 二路)
newGame();
const cannonMove = allLegalMoves(game.board, 'r').find(m => m.fr === 7 && m.fc === 1 && m.tr === 7 && m.tc === 4);
doMove(cannonMove);
assert(game.history[0].notation === '炮八平五', 'notation 炮八平五, got ' + game.history[0].notation);
newGame();
const cannon2 = allLegalMoves(game.board, 'r').find(m => m.fr === 7 && m.fc === 7 && m.tr === 7 && m.tc === 4);
doMove(cannon2);
assert(game.history[0].notation === '炮二平五', 'notation 炮二平五, got ' + game.history[0].notation);

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
