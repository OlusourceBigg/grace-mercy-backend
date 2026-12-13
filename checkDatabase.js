// @ts-nocheck
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('./src/models/User');

async function migrateAndClean() {
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) {
    console.error('❌ MONGO_URI not found in .env');
    process.exit(1);
  }

  try {
    await mongoose.connect(uri);
    console.log('✅ Connected to MongoDB:', mongoose.connection.name);

    const db = mongoose.connection.db;
    const collections = await db.listCollections().toArray();
    const collectionNames = collections.map((c) => c.name);
    console.log('📂 Existing collections:', collectionNames.join(', '));

    // 1. Drop stale unique email index on 'users' if it exists
    if (collectionNames.includes('users')) {
      const userIndexes = await db.collection('users').indexes();
      for (const idx of userIndexes) {
        if (idx.name === 'email_1') {
          await db.collection('users').dropIndex('email_1');
          console.log('🧹 Dropped stale unique index: email_1 on users');
        }
      }
    }

    // 2. Migrate any records from 'members' into 'users'
    if (collectionNames.includes('members')) {
      const legacyMembers = await db.collection('members').find({}).toArray();
      console.log(`🔎 Found ${legacyMembers.length} record(s) in 'members' collection.`);

      let migratedCount = 0;
      let skippedCount = 0;

      for (const m of legacyMembers) {
        const phone = (m.phone || m.phoneNumber || '').trim();
        const memberId = (m.memberId || '').trim();

        if (!phone && !memberId) {
          skippedCount++;
          continue;
        }

        // Check if user already exists in 'users' by phone or memberId
        const query = [];
        if (phone) query.push({ phone });
        if (memberId) query.push({ memberId });

        const existingUser = await db.collection('users').findOne({ $or: query });

        if (existingUser) {
          console.log(`⏭️  Already in users: ${m.fullName || m.name} (${phone || memberId})`);
          skippedCount++;
        } else {
          // Insert directly into 'users' collection so already-hashed passwords are NOT double-hashed
          const newUserDoc = {
            fullName: m.fullName || m.name || 'Cooperative Member',
            phone: phone || `0800${Math.floor(1000000 + Math.random() * 9000000)}`,
            email: (m.email || '').toLowerCase().trim(),
            password: m.password, // Preserves existing bcrypt hash
            memberId: memberId || `GM-2026-${Math.floor(1000 + Math.random() * 9000)}`,
            role: m.role || 'Member',
            adminTitle: m.adminTitle || '',
            totalSavings: Number(m.totalSavings) || 0,
            monthlyThrift: Number(m.monthlyThrift) || 10000,
            shareCapital: Number(m.shareCapital) || 0,
            kycStatus: m.kycStatus || 'Pending',
            nin: m.nin || '',
            address: m.address || '',
            nextOfKin: m.nextOfKin || '',
            disbursementAccount: m.disbursementAccount || {
              bankName: '',
              accountNumber: '',
              accountName: '',
            },
            createdAt: m.createdAt || new Date(),
            updatedAt: new Date(),
          };

          await db.collection('users').insertOne(newUserDoc);
          console.log(`✅ Migrated to users: ${newUserDoc.fullName} (${newUserDoc.memberId})`);
          migratedCount++;
        }
      }

      // 3. Archive the old 'members' collection so nothing writes/reads it accidentally
      if (!collectionNames.includes('members_backup_archive')) {
        await db.collection('members').rename('members_backup_archive');
        console.log('📦 Renamed old "members" collection to "members_backup_archive"');
      }

      console.log(`\n🎉 Summary: ${migratedCount} migrated, ${skippedCount} skipped/already present.`);
    } else {
      console.log('ℹ️  No separate "members" collection found.');
    }

    // 4. List all active users in 'users' for confirmation
    const allUsers = await User.find({}).select('fullName phone memberId role totalSavings');
    console.log('\n📋 Active Cooperative Accounts in "users":');
    allUsers.forEach((u) => {
      console.log(`   - ${u.memberId} | ${u.fullName} | ${u.phone} | Role: ${u.role} | Savings: ₦${u.totalSavings}`);
    });
  } catch (err) {
    console.error('❌ Migration Error:', err);
  } finally {
    await mongoose.disconnect();
    console.log('\n🔌 Disconnected from MongoDB.');
    process.exit(0);
  }
}

migrateAndClean();