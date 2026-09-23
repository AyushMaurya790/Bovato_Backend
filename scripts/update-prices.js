const mongoose = require('mongoose');
const uri = 'mongodb+srv://7cscommindiaofficail_db_user:TFaoNqSw7oVFMlfS@cluster0.onr2wki.mongodb.net/bovato?retryWrites=true&w=majority&appName=Cluster0';

const products = [
  { slug: 'bright-up-face-wash', name: 'Bright-Up Face Wash', mrp: 495, price: 460 },
  { slug: 'hydra-face-cream', name: 'Hydra Care Face Cream', mrp: 545, price: 518 },
  { slug: 'daily-defense-spf-50', name: 'Sunready Invisible Sunscreen SPF 50 PA++++', mrp: 595, price: 565 },
  { slug: 'beard-growth-oil', name: 'Grey Fix Hair & Beard Concealer', mrp: 549, price: 522 },
  { slug: 'beard-recharge-wash', name: 'Beard Recharge Beard Wash', mrp: 395, price: 375 },
  { slug: 'repair-lip-balm', name: 'Ultra Protect Lip Balm SPF 50 PA++++', mrp: 249, price: 237 },
  { slug: 'energizing-body-wash', name: 'Skin Energizing Body Wash', mrp: 495, price: 470 },
  { slug: 'nourishing-body-lotion', name: 'Ultra Hydrating Body Lotion - SPF 35+', mrp: 549, price: 522 },
  { slug: 'anti-dandruff-shampoo', name: 'Hair Revive Shampoo', mrp: 595, price: 553 },
  { slug: 'd-tan-cream', name: 'Tan Reset De-Tan Pack', mrp: 590, price: 561 },
  { slug: 'instant-glow-cream', name: 'Flicker Silk & Touch Instant Glow Cream', mrp: 995, price: 945 }
];

async function sync() {
  await mongoose.connect(uri);
  console.log('Connected to MongoDB');
  const Product = mongoose.models.Product || mongoose.model('Product', new mongoose.Schema({ slug: String, name: String, mrp: Number, price: Number }, { strict: false }));
  for (const p of products) {
    const res = await Product.updateOne({ slug: p.slug }, { $set: { price: p.price, mrp: p.mrp } });
    console.log(p.slug, 'matched:', res.matchedCount, 'modified:', res.modifiedCount);
  }
  await mongoose.disconnect();
  console.log('Sync complete');
}

sync().catch(console.error);
