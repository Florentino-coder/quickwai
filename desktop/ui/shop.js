// The shop info dialog: facts (topic and answer) and products. The AI reply helper may quote only these.
// Uses el() and $() from main.js, which loads first.
(() => {
  let draft = { facts: [], products: [] };

  const row = (fields, item, list, render) => el('div', { className: 'shoprow' },
    ...fields.map(([key, placeholder]) => el('input', {
      value: item[key] || '',
      placeholder,
      oninput: (event) => { item[key] = event.target.value; },
    })),
    el('button', { className: 'link', textContent: 'ลบ', title: 'ลบแถวนี้', onclick: () => { list.splice(list.indexOf(item), 1); render(); } }));

  function renderFacts() {
    $('shopFacts').replaceChildren(...draft.facts.map((item) => row([['key', 'หัวข้อ เช่น ค่าส่ง'], ['value', 'คำตอบ เช่น 50 บาท ซื้อครบ 500 ส่งฟรี']], item, draft.facts, renderFacts)));
  }

  function renderProducts() {
    $('shopProducts').replaceChildren(
      el('div', { className: 'shoprow head' }, ...['ชื่อ', 'ชื่อที่ลูกค้าเรียก', 'ราคา', 'หมายเหตุ', ''].map((t) => el('span', { textContent: t }))),
      ...draft.products.map((item) => row([['name', 'เสื้อลายดอก'], ['aliases', 'ตัวดอก, เสื้อดอก'], ['price', '290 บาท'], ['note', 'มีไซซ์ S-XL']], item, draft.products, renderProducts)));
  }

  async function openShop() {
    const { shop, suggested } = await qr.getShop();
    draft = { facts: shop.facts.map((f) => ({ ...f })), products: shop.products.map((p) => ({ ...p })) };
    // First time: show the common topics as rows to fill in.
    if (!draft.facts.length) draft.facts = suggested.map((key) => ({ key, value: '' }));
    renderFacts();
    renderProducts();
    $('shopNote').textContent = '';
    $('shop').showModal();
  }

  $('shopBtn').onclick = openShop;
  $('cancelShop').onclick = () => $('shop').close();
  $('addFact').onclick = () => {
    draft.facts.push({ key: '', value: '' });
    renderFacts();
    $('shopFacts').lastElementChild.querySelector('input').focus();
  };
  $('addProduct').onclick = () => {
    draft.products.push({ name: '', aliases: '', price: '', note: '' });
    renderProducts();
    $('shopProducts').lastElementChild.querySelector('input').focus();
  };
  $('saveShop').onclick = async () => {
    const saved = await qr.saveShop(draft);
    $('shopNote').textContent = `บันทึกแล้ว ${saved.facts.length} หัวข้อ · สินค้า ${saved.products.length} รายการ`;
    setTimeout(() => $('shop').close(), 700);
  };
})();
