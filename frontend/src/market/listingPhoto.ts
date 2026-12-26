/** Turns a photo from a phone or camera into the WebP the server accepts (under 600 KB). */
const LIMIT = 560 * 1024;
const LONG_EDGE = 1800;

export async function makeListingPhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name} could not be read as a photo. Use a JPG, PNG or WebP file.`);
  }
  try {
    let edge = Math.min(LONG_EDGE, Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 6; attempt++) {
      const scale = edge / Math.max(bitmap.width, bitmap.height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser cannot resize photos.');
      // Product cut-outs with a transparent background get a white one.
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
      if (!blob || blob.type !== 'image/webp') throw new Error('This browser cannot make WebP photos. Try Chrome, Edge or Firefox.');
      if (blob.size <= LIMIT) return blob;
      edge = Math.round(edge * 0.8);
    }
    throw new Error(`${file.name} is too detailed to make small enough. Try another photo.`);
  } finally {
    bitmap.close();
  }
}
