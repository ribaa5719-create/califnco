import { getFirestore } from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';

import { app } from './firebase';

export const firestore = getFirestore(app);
export const functions = getFunctions(app, 'us-central1');
