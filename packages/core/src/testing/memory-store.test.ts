import { describeKarteiStoreContract } from './contract.js';
import { createMemoryStore } from './memory-store.js';

describeKarteiStoreContract(() => Promise.resolve(createMemoryStore()), { sync: true });
