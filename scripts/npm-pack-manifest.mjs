function isNpmPackManifest(candidate) {
  return (
    candidate !== null &&
    typeof candidate === "object" &&
    !Array.isArray(candidate) &&
    typeof candidate.filename === "string" &&
    candidate.filename.trim().length > 0
  );
}

export function selectNpmPackManifest(parsed) {
  if (Array.isArray(parsed)) {
    return parsed.find(isNpmPackManifest);
  }

  if (isNpmPackManifest(parsed)) {
    return parsed;
  }

  if (parsed !== null && typeof parsed === "object") {
    return Object.values(parsed).find(isNpmPackManifest);
  }

  return undefined;
}
