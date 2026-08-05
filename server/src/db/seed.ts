/**
 * Database seed script
 * Run: npm run seed
 *
 * Creates:
 *  - Admin user  (admin@etcs.local / Admin1234!)
 *  - Operator user (operator@etcs.local / Operator1234!)
 *  - 10 sample traffic signals around New Delhi
 */

import 'dotenv/config';
import mongoose from 'mongoose';
import { User } from '../models/User';
import { Signal } from '../models/Signal';
import { UserRole, SignalState } from '../types/enums';
import { config } from '../config/env';

const SAMPLE_SIGNALS = [
  { junctionId: 'J-001', name: 'Connaught Place North',    lat: 28.6329, lng: 77.2195 },
  { junctionId: 'J-002', name: 'Connaught Place South',    lat: 28.6280, lng: 77.2167 },
  { junctionId: 'J-003', name: 'India Gate West',          lat: 28.6127, lng: 77.2295 },
  { junctionId: 'J-004', name: 'India Gate East',          lat: 28.6121, lng: 77.2415 },
  { junctionId: 'J-005', name: 'Safdarjung Flyover',       lat: 28.5684, lng: 77.2060 },
  { junctionId: 'J-006', name: 'AIIMS Junction',           lat: 28.5686, lng: 77.2093 },
  { junctionId: 'J-007', name: 'Lodi Road Cross',          lat: 28.5908, lng: 77.2310 },
  { junctionId: 'J-008', name: 'Janpath – Tolstoy Marg',  lat: 28.6245, lng: 77.2188 },
  { junctionId: 'J-009', name: 'Ring Road North',          lat: 28.6451, lng: 77.2090 },
  { junctionId: 'J-010', name: 'Dhaula Kuan',              lat: 28.5937, lng: 77.1704 },
];

async function seed(): Promise<void> {
  console.log('🌱  Connecting to MongoDB…');
  await mongoose.connect(config.MONGO_URI);
  console.log('✅  Connected\n');

  // ── Users ─────────────────────────────────────────────────────────────────
  const users = [
    { name: 'System Admin',    email: 'admin@etcs.local',    password: 'Admin1234!',    role: UserRole.ADMIN    },
    { name: 'Duty Operator',   email: 'operator@etcs.local', password: 'Operator1234!', role: UserRole.OPERATOR },
    { name: 'Analytics Viewer',email: 'analytics@etcs.local',password: 'Analytics1234!',role: UserRole.ANALYTICS},
  ];

  for (const u of users) {
    const exists = await User.findOne({ email: u.email });
    if (exists) {
      console.log(`  ⚠️  User already exists: ${u.email}`);
      continue;
    }
    const user = new User({ name: u.name, email: u.email, passwordHash: u.password, role: u.role });
    await user.save();
    console.log(`  ✅  Created user: ${u.email}  (role: ${u.role})`);
  }

  // ── Signals ───────────────────────────────────────────────────────────────
  console.log('\n🚦  Seeding traffic signals…');
  for (const s of SAMPLE_SIGNALS) {
    const exists = await Signal.findOne({ junctionId: s.junctionId });
    if (exists) {
      console.log(`  ⚠️  Signal exists: ${s.junctionId}`);
      continue;
    }
    await Signal.create({
      junctionId:   s.junctionId,
      name:         s.name,
      lat:          s.lat,
      lng:          s.lng,
      currentState: SignalState.RED,
      stateChangedAt: new Date(),
      isOnline:     true,
      isUnderManualOverride: false,
      normalCycleSeconds:        { green: 45, amber: 5, red: 50 },
      emergencyGreenDurationSeconds: 120,
    });
    console.log(`  ✅  Signal: ${s.junctionId} — ${s.name}`);
  }

  console.log('\n✅  Seed complete.\n');
  console.log('  Login credentials:');
  console.log('  ┌─────────────────────────────────────────────────────┐');
  console.log('  │  Admin     admin@etcs.local     / Admin1234!        │');
  console.log('  │  Operator  operator@etcs.local  / Operator1234!     │');
  console.log('  │  Analytics analytics@etcs.local / Analytics1234!    │');
  console.log('  └─────────────────────────────────────────────────────┘');

  await mongoose.disconnect();
  process.exit(0);
}

seed().catch(err => {
  console.error('❌  Seed failed:', err);
  process.exit(1);
});
