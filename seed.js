// Создаёт файлы данных при первом запуске.
// ВАЖНО: если файл уже существует — не трогает его.
// Это защищает историю продаж и смены от стирания при каждом перезапуске сервера.

const fs = require('fs');
const path = require('path');

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

function seedIfMissing(filename, defaultData) {
  const filePath = path.join(dataDir, filename);
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(defaultData, null, 2));
    console.log('Создан файл: ' + filename);
  } else {
    console.log('Файл уже существует, пропускаю: ' + filename);
  }
}

// Пользователи по умолчанию. Пароли можно сменить позже прямо в этом файле данных.
seedIfMissing('users.json', [
  { id: 'u1', username: 'kassir1', password: 'kassir123', name: 'Кассир 1', role: 'cashier' },
  { id: 'u2', username: 'admin', password: 'admin123', name: 'Администратор', role: 'admin' }
]);

// Стартовый ассортимент — поменять/дополнить можно прямо в приложении на вкладке "Меню".
seedIfMissing('menu.json', [
  { id: 'm1', name: 'Донер классический', category: 'Донер', price: 1500, active: true },
  { id: 'm2', name: 'Донер большой', category: 'Донер', price: 1900, active: true },
  { id: 'm3', name: 'Лаваш с курицей', category: 'Лаваш', price: 1400, active: true },
  { id: 'm4', name: 'Лаваш с говядиной', category: 'Лаваш', price: 1600, active: true },
  { id: 'm5', name: 'Картофель фри', category: 'Гарнир', price: 700, active: true },
  { id: 'm6', name: 'Кола 0.5', category: 'Напитки', price: 400, active: true },
  { id: 'm7', name: 'Вода 0.5', category: 'Напитки', price: 300, active: true }
]);

seedIfMissing('shifts.json', []);
seedIfMissing('orders.json', []);
seedIfMissing('counter.json', { nextReceiptNumber: 1 });

console.log('Готово.');
