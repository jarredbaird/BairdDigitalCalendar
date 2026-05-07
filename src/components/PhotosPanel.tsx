import React, { useEffect, useState } from "react";
import { fetchPhotos } from "../services/photos";

export default function PhotosPanel() {
  const [photos, setPhotos] = useState<string[]>([]);

  useEffect(() => {
    fetchPhotos().then(setPhotos);
  }, []);

  return (
    <div className="panel photos">
      <h2>Photos</h2>
      <div className="grid">
        {photos.map((p, i) => (
          <img key={i} src={p} alt={`photo-${i}`} />
        ))}
      </div>
    </div>
  );
}
