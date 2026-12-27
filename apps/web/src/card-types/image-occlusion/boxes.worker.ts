import { findBoxes, type Pixels } from '@kartei/card-types/boxes';

onmessage = (e: MessageEvent<Pixels>): void => {
  postMessage(findBoxes(e.data));
};
