export async function fetchPhotos(): Promise<string[]> {
  // TODO: swap implementation to call Google Photos API using OAuth2 credentials.
  // For now return a few placeholder image URLs.
  return [
    "https://picsum.photos/400/300?random=1",
    "https://picsum.photos/400/300?random=2",
    "https://picsum.photos/400/300?random=3",
    "https://picsum.photos/400/300?random=4",
  ];
}
