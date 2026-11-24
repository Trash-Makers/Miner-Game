'use strict';

const art = globalThis.minerArtCatalog;
const dialog = document.querySelector('#asset');
const dialogTitle = document.querySelector('#asset-title');
const dialogImage = document.querySelector('#asset-image');
const dialogPath = document.querySelector('#asset-path');

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function image(file) {
  const img = node('img');
  img.src = file;
  img.alt = '';
  img.loading = 'lazy';
  return img;
}

function showAsset(name, file) {
  dialogTitle.textContent = name;
  dialogImage.src = file;
  dialogImage.alt = name;
  dialogPath.textContent = file;
  dialog.showModal();
}

function assetCard(name, file) {
  const button = node('button', 'asset-card');
  button.type = 'button';
  button.append(image(file), node('span', '', name));
  button.addEventListener('click', () => showAsset(name, file));
  return button;
}

const floorPicker = document.querySelector('#floor-picker');
const roomGrid = document.querySelector('#rooms');
const floorButtons = new Map();

function selectFloor(key) {
  const floor = art.floors[key];
  for (const [id, button] of floorButtons) {
    button.setAttribute('aria-pressed', String(id === key));
  }
  document.querySelector('#room-title').textContent = floor.name;
  document.querySelector('#room-clue').textContent = floor.clue;
  roomGrid.replaceChildren(assetCard('矿层场景图', floor.illustration), ...art.roomNodeOrder.map(id => {
    const { name, file } = floor.rooms[id];
    return assetCard(name, file);
  }));
}

for (const key of art.storyFloorOrder) {
  const floor = art.floors[key];
  const button = node('button', 'floor');
  button.type = 'button';
  button.style.setProperty('--accent', floor.accent);
  button.append(image(floor.illustration), node('b', '', floor.name));
  button.addEventListener('click', () => selectFloor(key));
  floorButtons.set(key, button);
  floorPicker.append(button);
}
selectFloor(art.storyFloorOrder[0]);

function collection(selector, entries, card) {
  document.querySelector(selector).replaceChildren(...Object.values(entries).map(card));
}

function spriteFigure(file, label) {
  const figure = node('figure');
  figure.append(image(file), node('figcaption', '', label));
  return figure;
}

function figureCard({ name, portrait, detail }, sprites) {
  const card = node('article', 'figure-card');
  const small = node('div', 'sprite-pair');
  small.append(...sprites);
  card.append(assetCard(name, portrait), node('p', '', detail), small);
  return card;
}

collection('#crew-grid', art.characters, character => {
  const avatar = spriteFigure(character.avatar, '头像');
  const idle = node('figure');
  const frame = node('canvas');
  frame.width = 48;
  frame.height = 48;
  frame.role = 'img';
  frame.setAttribute('aria-label', character.name + '站姿');
  const strip = new Image();
  strip.src = character.motion.idle.file;
  strip.decode().then(() => {
    const ctx = frame.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(strip, 0, 0, 48, 48, 0, 0, 48, 48);
  }).catch(() => {
    frame.replaceWith(node('p', '', '站姿载入失败'));
  });
  idle.append(frame, node('figcaption', '', '站姿'));
  return figureCard(character, [avatar, idle]);
});

collection('#guards-grid', art.enemies, enemy => figureCard(enemy, [
  spriteFigure(enemy.sprites.idle, '待机'),
  spriteFigure(enemy.sprites.windup, '蓄力'),
  spriteFigure(enemy.sprites.hit, '受击'),
]));
collection('#ores-grid', art.ores, ore => assetCard(ore.name, ore.illustration));
collection('#gear-grid', art.equipment, ({ name, file }) => assetCard(name, file));
collection('#screen-grid', [...Object.values(art.screens), ...art.tutorial], ({ name, file }) => assetCard(name, file));
