const dotenv = require('dotenv');
const mongoose = require('mongoose');

// Load environment variables
dotenv.config();

const connectDB = require('../config/db');
const { Category } = require('../models');

const defaultCategories = [
  { name: 'Showpieces & Sculptures', description: 'Brass statues, resin figures, and handcrafted tabletop showpieces' },
  { name: 'God Figures & Idols', description: 'Sacred idols, pooja décor, and spiritual artifacts' },
  { name: 'Home Décor', description: 'Accent pieces, tabletop items, mirrors, and decorative accessories' },
  { name: 'Lamps & Lighting', description: 'Moroccan lanterns, ambient lamps, desk lamps, and hanging lights' },
  { name: 'Aroma & Fragrance', description: 'Essential oils, reed diffusers, incense burners, and room sprays' },
  { name: 'Curated Gift Items', description: 'Gift sets, novelty artisan items, and special occasion keepsakes' },
  { name: 'Wall Art & Hangings', description: 'Canvas wall art, metal wall hangings, and decorative frames' },
  { name: 'Vases & Planters', description: 'Ceramic vases, glass planters, and botanical tabletop vessels' },
  { name: 'Candle Holders', description: 'Tea light holders, pillar candle stands, and scented soy candles' },
  { name: 'Accessories & Other', description: 'Miscellaneous giftware, trinket trays, and decorative accessories' },
];

const seedCategories = async () => {
  console.log('--- Stockroom Category Seeding ---');

  await connectDB();

  if (mongoose.connection.readyState !== 1) {
    console.error('❌ [Error]: MongoDB connection is unavailable. Cannot seed categories without a live database.');
    process.exit(1);
  }

  try {
    let createdCount = 0;
    let skippedCount = 0;

    for (const item of defaultCategories) {
      const existing = await Category.findOne({
        name: { $regex: new RegExp(`^${item.name}$`, 'i') },
      });

      if (!existing) {
        await Category.create(item);
        createdCount++;
        console.log(`  + Created: ${item.name}`);
      } else {
        skippedCount++;
      }
    }

    console.log(`✅ [Done]: Seeded ${createdCount} categories (${skippedCount} already existed).`);
    process.exit(0);
  } catch (error) {
    console.error('❌ [Error seeding categories]:', error.message);
    process.exit(1);
  }
};

if (require.main === module) {
  seedCategories();
}

module.exports = { defaultCategories, seedCategories };
