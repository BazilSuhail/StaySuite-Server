// Read-only: reports HostListings rows that share a hostID. Deletes and updates nothing.
// Run before deploying the unique index on hostID:  bun scripts/check-host-listing-duplicates.js
// Reads MONGODB_URI from the environment (or from .env via dotenv). Exit code 1 means duplicates exist.
require('dotenv').config();
const mongoose = require('mongoose');

async function main() {
  await mongoose.connect(process.env.MONGODB_URI);
  const collection = mongoose.connection.collection('hostlistings');
  const duplicates = await collection
    .aggregate([
      {
        $group: {
          _id: '$hostID',
          count: { $sum: 1 },
          docIds: { $push: '$_id' },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ])
    .toArray();
  if (duplicates.length === 0) {
    console.log('OK: no duplicate hostID rows. Safe to build the unique index.');
  } else {
    console.log(`FOUND ${duplicates.length} hostID value(s) with duplicate rows:`);
    for (const d of duplicates) {
      console.log(`hostID ${d._id}: ${d.count} rows -> ${d.docIds.join(', ')}`);
    }
    console.log('Merge the "listings" arrays into one row and remove the others by hand, then re-run.');
    process.exitCode = 1;
  }
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error.message);
  process.exit(2);
});
