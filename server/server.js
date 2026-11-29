const express = require('express');
const dotenv = require('dotenv');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Stockroom API server initialized' });
});

app.listen(PORT, () => {
  console.log(`Stockroom server running on port ${PORT}`);
});
