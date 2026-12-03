const NEWS_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQn9T4BOnST2LO_iTcWSSsUHvJMJ_jiER9z9PXhcjqR6NQJjZIG6cye-Z2HYuKKeUUMmhKfF6muv9Xz/pub?output=csv';
const GALLERY_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vSBJiJ1BDeRnjSGCsWVlULcAPDfAxcWl4EElzjrFZN_bGQIlUI-kaWTrVapDBK_H0KBmFpcMb0E1zSA/pub?output=csv';

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseVideoUrl(url) {
  if (!url) return null;
  const trimmed = url.trim();
  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  if (ytMatch && ytMatch[1]) {
    const id = ytMatch[1];
    return {
      type: 'youtube',
      id,
      embedUrl: `https://www.youtube.com/embed/${id}?rel=0`,
      thumbUrl: `https://img.youtube.com/vi/${id}/hqdefault.jpg`
    };
  }
  if (/\.(mp4|webm|ogg)(\?.*)?$/i.test(trimmed)) {
    return { type: 'video', url: trimmed };
  }
  return null;
}

function extractMediaFromRow(row) {
  const images = [];
  const videos = [];

  // 1. Check dedicated video columns if present in the Google Sheet
  const videoFields = ['Video', 'Video Link', 'Video URL', 'YouTube', 'YouTube Link', 'YouTube URL'];
  videoFields.forEach(field => {
    if (row[field]) {
      row[field].split(',').forEach(part => {
        const v = parseVideoUrl(part);
        if (v) videos.push(v);
      });
    }
  });

  // 2. Check Photo Upload column (supports Google Drive images or pasted YouTube/video URLs)
  if (row['Photo Upload']) {
    row['Photo Upload'].split(',').map(s => s.trim()).filter(Boolean).forEach(url => {
      const video = parseVideoUrl(url);
      if (video) {
        videos.push(video);
        return;
      }
      const driveMatch = url.match(/id=([a-zA-Z0-9_-]+)/);
      if (driveMatch && driveMatch[1]) {
        images.push(`https://drive.google.com/thumbnail?id=${driveMatch[1]}&sz=w1200`);
      } else {
        images.push(url);
      }
    });
  }

  // 3. Also detect YouTube links pasted inside Story or Caption if no dedicated video column was used
  if (videos.length === 0) {
    const textBlob = `${row.Story || ''} ${row.Caption || ''}`;
    const urlMatches = textBlob.match(/https?:\/\/[^\s]+/g) || [];
    urlMatches.forEach(u => {
      const v = parseVideoUrl(u);
      if (v) videos.push(v);
    });
  }

  return { images, videos };
}

function makeSnippet(text, maxLen = 160) {
  if (!text) return '';
  const cleaned = text.replace(/https?:\/\/[^\s]+/g, '').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen).replace(/\s+\S*$/, '') + '...';
}

function formatStoryParagraphs(text) {
  if (!text) return '';
  return text
    .split(/\n+/)
    .map(p => p.trim())
    .filter(Boolean)
    .map(p => `<p>${escapeHtml(p)}</p>`)
    .join('');
}

document.addEventListener('DOMContentLoaded', () => {
  // --- 1. NEWS FEED PAGE (SNIPPETS -> ARTICLE.HTML) ---
  const newsContainer = document.getElementById('news-container');
  if (newsContainer && typeof Papa !== 'undefined') {
    fetch(NEWS_CSV_URL)
      .then(response => response.text())
      .then(csvText => {
        Papa.parse(csvText, {
          header: true,
          skipEmptyLines: true,
          complete: function(results) {
            const rows = results.data
              .map((row, idx) => ({ row, idx }))
              .filter(item => item.row.Headline && item.row.Headline.trim());

            if (rows.length === 0) {
              newsContainer.innerHTML = '<p style="grid-column: 1/-1; text-align: center;">No news updates yet. Check back soon!</p>';
              return;
            }

            rows.reverse().forEach(({ row, idx }) => {
              const dateStr = row.Timestamp ? row.Timestamp.split(' ')[0] : '';
              const { images, videos } = extractMediaFromRow(row);
              const thumbSrc = images[0] || (videos[0] && videos[0].thumbUrl) || '';
              const hasVideo = videos.length > 0;

              let mediaHtml = '<div class="news-image"></div>';
              if (thumbSrc) {
                mediaHtml = `
                  <div class="media-thumb-wrap">
                    <img src="${escapeHtml(thumbSrc)}" class="news-image" alt="${escapeHtml(row.Headline)}" loading="lazy">
                    ${hasVideo ? '<span class="video-pill">VIDEO</span><span class="video-play-badge">&#9654;</span>' : ''}
                  </div>
                `;
              }

              const articleUrl = `article.html?id=${idx}`;
              const snippet = makeSnippet(row.Story, 160);

              const card = document.createElement('article');
              card.className = 'news-card fade-in-up is-visible';
              card.innerHTML = `
                ${mediaHtml}
                <div class="news-content">
                  <span class="news-date">${escapeHtml(dateStr)}</span>
                  <h3 class="news-title">${escapeHtml(row.Headline)}</h3>
                  <p class="news-excerpt">${escapeHtml(snippet)}</p>
                  <a href="${articleUrl}" class="news-read-more">Read Full Story &rarr;</a>
                </div>
              `;
              card.addEventListener('click', (e) => {
                if (e.target.tagName !== 'A') {
                  window.location.href = articleUrl;
                }
              });
              newsContainer.appendChild(card);
            });
          }
        });
      })
      .catch(err => {
        console.error('Error fetching news:', err);
        newsContainer.innerHTML = '<p style="grid-column: 1/-1; text-align: center;">Unable to load news updates right now.</p>';
      });
  }

  // --- 2. WORDPRESS-STYLE ARTICLE DETAIL PAGE ---
  const articleContainer = document.getElementById('article-container');
  if (articleContainer && typeof Papa !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const idParam = params.get('id');
    const targetIdx = idParam !== null ? parseInt(idParam, 10) : NaN;

    fetch(NEWS_CSV_URL)
      .then(response => response.text())
      .then(csvText => {
        Papa.parse(csvText, {
          header: true,
          skipEmptyLines: true,
          complete: function(results) {
            const row = !isNaN(targetIdx) ? results.data[targetIdx] : null;
            if (!row || !row.Headline) {
              articleContainer.innerHTML = `
                <div class="article-card" style="padding: 3rem; text-align: center;">
                  <h2>Story Not Found</h2>
                  <p style="margin: 1rem 0 2rem; color: #666;">The news article you are looking for could not be found.</p>
                  <a href="news.html" class="btn btn-primary">Browse All News</a>
                </div>
              `;
              return;
            }

            document.title = `${row.Headline} | Kafui Tot Center`;
            const dateStr = row.Timestamp ? row.Timestamp.split(' ')[0] : '';
            const { images, videos } = extractMediaFromRow(row);

            let mediaBlock = '';
            if (videos.length > 0) {
              const v = videos[0];
              if (v.type === 'youtube') {
                mediaBlock += `
                  <div class="article-video-wrap">
                    <iframe src="${escapeHtml(v.embedUrl)}" title="${escapeHtml(row.Headline)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
                  </div>
                `;
              } else if (v.type === 'video') {
                mediaBlock += `
                  <div class="article-video-wrap">
                    <video controls preload="metadata"><source src="${escapeHtml(v.url)}"></video>
                  </div>
                `;
              }
            } else if (images.length > 0) {
              mediaBlock += `<img src="${escapeHtml(images[0])}" class="article-hero-img" alt="${escapeHtml(row.Headline)}">`;
            }

            const extraImagesHtml = (videos.length > 0 ? images : images.slice(1))
              .map(src => `<img src="${escapeHtml(src)}" alt="${escapeHtml(row.Headline)}" style="width: 100%; border-radius: 12px; margin-top: 1.5rem;">`)
              .join('');

            articleContainer.innerHTML = `
              <article class="article-card">
                ${mediaBlock}
                <div class="article-body">
                  <span class="news-date">${escapeHtml(dateStr)}</span>
                  <h1>${escapeHtml(row.Headline)}</h1>
                  <div class="article-story">
                    ${formatStoryParagraphs(row.Story)}
                  </div>
                  ${extraImagesHtml}
                  <div style="margin-top: 2.5rem; padding-top: 1.5rem; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem;">
                    <a href="news.html" class="btn btn-outline" style="color: var(--sea-blue-dark); border-color: var(--sea-blue-dark);">&larr; All News</a>
                    <a href="index.html#donate" class="btn btn-primary">Support Kafui Tot Center</a>
                  </div>
                </div>
              </article>
            `;
          }
        });
      })
      .catch(err => {
        console.error('Error loading article:', err);
        articleContainer.innerHTML = '<div class="article-card" style="padding: 3rem; text-align: center;">Unable to load this story right now.</div>';
      });
  }

  // --- 3. GALLERY PAGE WITH LIGHTBOX & VIDEO SUPPORT ---
  const galleryContainer = document.querySelector('.gallery-grid');
  if (galleryContainer && window.location.pathname.includes('gallery.html') && typeof Papa !== 'undefined') {
    const lightbox = document.getElementById('gallery-lightbox');
    const lightboxMedia = document.getElementById('lightbox-media');
    const lightboxCaption = document.getElementById('lightbox-caption');
    const closeBtn = document.getElementById('lightbox-close');
    const prevBtn = document.getElementById('lightbox-prev');
    const nextBtn = document.getElementById('lightbox-next');

    let galleryItems = [];
    let currentIndex = 0;

    function renderLightbox(index) {
      if (!lightbox || galleryItems.length === 0) return;
      currentIndex = (index + galleryItems.length) % galleryItems.length;
      const item = galleryItems[currentIndex];

      if (item.kind === 'youtube') {
        lightboxMedia.innerHTML = `<iframe src="${escapeHtml(item.embedUrl)}&autoplay=1" title="${escapeHtml(item.caption)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
      } else if (item.kind === 'video') {
        lightboxMedia.innerHTML = `<video controls autoplay><source src="${escapeHtml(item.url)}"></video>`;
      } else {
        lightboxMedia.innerHTML = `<img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.caption)}">`;
      }

      lightboxCaption.textContent = item.caption || '';
      lightboxCaption.style.display = item.caption ? 'block' : 'none';
      lightbox.classList.add('open');
      document.body.style.overflow = 'hidden';
    }

    function closeLightbox() {
      if (!lightbox) return;
      lightbox.classList.remove('open');
      lightboxMedia.innerHTML = '';
      document.body.style.overflow = '';
    }

    if (closeBtn) closeBtn.addEventListener('click', closeLightbox);
    if (prevBtn) prevBtn.addEventListener('click', () => renderLightbox(currentIndex - 1));
    if (nextBtn) nextBtn.addEventListener('click', () => renderLightbox(currentIndex + 1));
    if (lightbox) {
      lightbox.addEventListener('click', (e) => {
        if (e.target === lightbox) closeLightbox();
      });
    }
    document.addEventListener('keydown', (e) => {
      if (!lightbox || !lightbox.classList.contains('open')) return;
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowLeft') renderLightbox(currentIndex - 1);
      if (e.key === 'ArrowRight') renderLightbox(currentIndex + 1);
    });

    fetch(GALLERY_CSV_URL)
      .then(response => response.text())
      .then(csvText => {
        Papa.parse(csvText, {
          header: true,
          skipEmptyLines: true,
          complete: function(results) {
            const data = results.data;
            if (data.length === 0) {
              galleryContainer.innerHTML = '<p style="grid-column: 1/-1; text-align: center;">No pictures or videos uploaded yet.</p>';
              return;
            }

            galleryContainer.innerHTML = '';
            let globalItemCount = 0;

            data.reverse().forEach((row) => {
              const { images, videos } = extractMediaFromRow(row);
              const totalCount = images.length + videos.length;
              if (totalCount === 0) return;

              const rowMedia = [
                ...videos.map(v => v.type === 'youtube'
                  ? { kind: 'youtube', embedUrl: v.embedUrl, thumbUrl: v.thumbUrl }
                  : { kind: 'video', url: v.url, thumbUrl: '' }),
                ...images.map(url => ({ kind: 'image', url, thumbUrl: url }))
              ];

              rowMedia.forEach((media, idxInRow) => {
                const delayClass = (globalItemCount % 3 === 1) ? 'delay-1' : (globalItemCount % 3 === 2) ? 'delay-2' : '';
                globalItemCount++;

                const captionText = row.Caption
                  ? (rowMedia.length > 1 ? `${row.Caption} (${idxInRow + 1}/${rowMedia.length})` : row.Caption)
                  : '';

                const itemIndex = galleryItems.length;
                galleryItems.push({ ...media, caption: captionText });

                const item = document.createElement('div');
                item.className = `gallery-item fade-in-up is-visible ${delayClass}`;
                item.setAttribute('role', 'button');
                item.setAttribute('tabindex', '0');

                if (media.kind === 'youtube') {
                  item.innerHTML = `
                    <div class="media-thumb-wrap">
                      <img src="${escapeHtml(media.thumbUrl)}" alt="${escapeHtml(captionText || 'Video')}" loading="lazy">
                      <span class="video-pill">VIDEO</span>
                      <span class="video-play-badge">&#9654;</span>
                    </div>
                  `;
                } else if (media.kind === 'video') {
                  item.innerHTML = `
                    <div class="media-thumb-wrap" style="height: 250px; display: flex; align-items: center; justify-content: center;">
                      <span class="video-pill">VIDEO</span>
                      <span class="video-play-badge">&#9654;</span>
                    </div>
                  `;
                } else {
                  item.innerHTML = `<img src="${escapeHtml(media.url)}" alt="${escapeHtml(captionText || 'Gallery Image')}" loading="lazy">`;
                }

                if (captionText) {
                  const captionHtml = document.createElement('div');
                  captionHtml.style.padding = '0.75rem';
                  captionHtml.style.textAlign = 'center';
                  captionHtml.style.backgroundColor = '#fff';
                  captionHtml.style.fontWeight = '600';
                  captionHtml.textContent = captionText;
                  item.appendChild(captionHtml);
                }

                item.addEventListener('click', () => renderLightbox(itemIndex));
                item.addEventListener('keydown', (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    renderLightbox(itemIndex);
                  }
                });

                galleryContainer.appendChild(item);
              });
            });
          }
        });
      })
      .catch(err => {
        console.error('Error fetching gallery:', err);
        galleryContainer.innerHTML = '<p style="grid-column: 1/-1; text-align: center;">Unable to load gallery items right now.</p>';
      });
  }
});
