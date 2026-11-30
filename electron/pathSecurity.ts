import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * Resolves a path canonically via `fs.realpathSync`, walking up to the deepest
 * existing ancestor if the leaf does not yet exist (e.g. before file creation).
 */
export const resolveCanonicalPath = (targetPath: string): string => {
  const resolved = path.resolve(targetPath);
  let current = resolved;
  const missingSegments: string[] = [];

  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    missingSegments.unshift(path.basename(current));
    current = parent;
  }

  let canonicalAncestor = current;
  try {
    if (fs.existsSync(current)) {
      canonicalAncestor = fs.realpathSync(current);
    }
  } catch {
    // Fall back to path.resolve if realpathSync cannot read the ancestor
  }

  const fullCanonical = missingSegments.length > 0
    ? path.join(canonicalAncestor, ...missingSegments)
    : canonicalAncestor;

  return os.platform() === 'win32' ? fullCanonical.toLowerCase() : fullCanonical;
};

/**
 * Checks whether `filePath` is strictly contained within at least one of `allowedBasePaths`.
 * Returns false if `filePath` equals a base directory itself, protecting root folders from deletion.
 */
export const isPathInAllowedBases = (filePath: string, allowedBasePaths: string[]): boolean => {
  if (!filePath || typeof filePath !== 'string') return false;
  const validBases = allowedBasePaths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
  if (validBases.length === 0) return false;

  const canonicalTarget = resolveCanonicalPath(filePath);

  return validBases.some((base) => {
    const canonicalBase = resolveCanonicalPath(base);
    const basePrefix = canonicalBase.endsWith(path.sep) ? canonicalBase : canonicalBase + path.sep;
    return canonicalTarget.startsWith(basePrefix);
  });
};

export const createPathValidator = (readSettings: () => Record<string, any> | null) => {
  return (filePath: string): boolean => {
    const settings = readSettings();
    if (!settings) return false;
    return isPathInAllowedBases(filePath, [
      settings.pythonProjectsPath,
      settings.nodejsProjectsPath,
      settings.webAppsPath,
      settings.javaProjectsPath,
      settings.delphiProjectsPath,
    ]);
  };
};
