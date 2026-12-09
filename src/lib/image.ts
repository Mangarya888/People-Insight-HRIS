export const MAX_ATTENDANCE_PHOTO_BYTES = 307_200; // 300 KB
const TARGET_ATTENDANCE_PHOTO_BYTES = 153_600; // 150 KB

/**
 * Capture a video frame and compress to JPEG (target 100-150 KB, hard max 300 KB).
 */
export async function captureAndCompressVideoFrame(
  video: HTMLVideoElement,
): Promise<Blob> {
  const width = video.videoWidth || 640;
  const height = video.videoHeight || 480;

  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(width, height));
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Gagal menyiapkan kanvas foto kamera.');
  }
  ctx.drawImage(video, 0, 0, targetW, targetH);

  const qualities = [0.82, 0.72, 0.6, 0.48, 0.36];
  let bestBlob: Blob | null = null;

  for (const q of qualities) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', q),
    );
    if (!blob) continue;
    bestBlob = blob;
    if (blob.size <= TARGET_ATTENDANCE_PHOTO_BYTES) {
      return blob;
    }
  }

  if (!bestBlob || bestBlob.size > MAX_ATTENDANCE_PHOTO_BYTES) {
    throw new Error('Ukuran foto hasil kompresi melebihi batas 300 KB. Coba ambil ulang.');
  }

  return bestBlob;
}
