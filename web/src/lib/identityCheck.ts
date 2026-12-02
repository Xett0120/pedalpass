/**
 * AI-assisted face check that runs entirely in the staff member's browser.
 * Photos never leave PedalPass's own system (Supabase storage -> this browser).
 * The ID and COR content are reviewed manually by an administrator.
 */
import { Human } from '@vladmandic/human';

export type CheckResult = {
  /** 0-1, null when a face could not be found in one of the photos. */
  faceSimilarity: number | null;
  faceVerdict: 'strong' | 'possible' | 'no_match' | 'no_face';
};

const STRONG = 0.46;
const POSSIBLE = 0.4;

let human: Human | null = null;

async function getHuman(): Promise<Human> {
  if (!human) {
    const loaded = new Human({
      modelBasePath: '/models/',
      face: {
        enabled: true,
        detector: { rotation: true, maxDetected: 3, minConfidence: 0.3 },
        mesh: { enabled: true },
        description: { enabled: true },
        iris: { enabled: false },
        attention: { enabled: false },
        emotion: { enabled: false },
        antispoof: { enabled: false },
        liveness: { enabled: false },
      },
      body: { enabled: false },
      hand: { enabled: false },
      object: { enabled: false },
      gesture: { enabled: false },
      filter: { enabled: false },
    });
    await loaded.load();
    human = loaded;
  }
  return human;
}

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what} took too long`)), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

async function embedding(image: ImageBitmap): Promise<number[] | null> {
  const h = await getHuman();
  const result = await h.detect(image);
  const faces = result.face.filter((face) => face.embedding?.length);
  if (!faces.length) return null;
  const biggest = faces.reduce((a, b) => (a.box[2] * a.box[3] >= b.box[2] * b.box[3] ? a : b));
  return biggest.embedding ?? null;
}

async function fetchBlob(url: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`photo download failed (${response.status})`);
  return response.blob();
}

export async function checkIdentity(urls: { id: string; selfie: string }): Promise<CheckResult> {
  const [idBlob, selfieBlob] = await Promise.all([fetchBlob(urls.id), fetchBlob(urls.selfie)]);

  const h = await withTimeout(getHuman(), 60_000, 'Loading the face models');
  const [idFace, selfieFace] = await withTimeout(
    (async () => [
      await embedding(await createImageBitmap(idBlob)),
      await embedding(await createImageBitmap(selfieBlob)),
    ])(),
    60_000,
    'Comparing faces',
  );
  const faceSimilarity = idFace && selfieFace ? h.match.similarity(idFace, selfieFace) : null;
  const faceVerdict =
    faceSimilarity === null
      ? 'no_face'
      : Math.round(faceSimilarity * 100) >= Math.round(STRONG * 100)
        ? 'strong'
        : Math.round(faceSimilarity * 100) >= Math.round(POSSIBLE * 100)
          ? 'possible'
          : 'no_match';

  return { faceSimilarity, faceVerdict };
}
