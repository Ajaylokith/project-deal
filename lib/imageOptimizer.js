const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');

/**
 * Optimizes an uploaded image buffer (auto-rotate, max 1600px, WebP compression)
 * and writes it to targetDir. Falls back to raw image write if sharp rejects the format.
 */
async function optimizeAndSaveImage(buffer, originalName, targetDir, prefix = 'img') {
  fs.mkdirSync(targetDir, { recursive: true });
  const id = `${prefix}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;

  try {
    const pipeline = sharp(buffer, { failOn: 'none' })
      .rotate()
      .resize({
        width: 1600,
        height: 1600,
        fit: 'inside',
        withoutEnlargement: true
      })
      .webp({ quality: 82, effort: 4 });

    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
    const filename = `${id}.webp`;
    const filePath = path.join(targetDir, filename);
    fs.writeFileSync(filePath, data);

    return {
      filename,
      width: info.width || null,
      height: info.height || null,
      sizeBytes: data.length,
      mimetype: 'image/webp'
    };
  } catch {
    const ext = path.extname(originalName || '').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.jpg';
    const allowedExts = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
    const safeExt = allowedExts.includes(ext) ? ext : '.jpg';
    const filename = `${id}${safeExt}`;
    const filePath = path.join(targetDir, filename);
    fs.writeFileSync(filePath, buffer);

    return {
      filename,
      width: null,
      height: null,
      sizeBytes: buffer.length,
      mimetype: 'image/*'
    };
  }
}

/**
 * Safely deletes a file inside an allowed base directory.
 */
function safeDeleteFile(baseDir, filename) {
  if (!filename) return;
  const cleanName = path.basename(filename);
  const fullPath = path.join(baseDir, cleanName);
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(fullPath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return;
  if (fs.existsSync(resolvedTarget)) {
    try {
      fs.unlinkSync(resolvedTarget);
    } catch {
      // Ignore unlink errors
    }
  }
}

module.exports = {
  optimizeAndSaveImage,
  safeDeleteFile
};
