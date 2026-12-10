const releasesUrl = 'https://github.com/vavaren/print_label/releases';
const version = document.querySelector('#version');
const status = document.querySelector('#release-status');
const releaseNotes = document.querySelector('#release-notes');
const downloads = document.querySelectorAll('[data-file]');
const platform = navigator.userAgentData?.platform || navigator.platform;
const recommended = /^win/i.test(platform) ? 'windows' : /^mac/i.test(platform) ? 'mac' : null;

if (recommended) {
    const card = document.getElementById(recommended);
    card.classList.add('recommended');
    card.parentElement.prepend(card);
}

fetch('https://api.github.com/repos/vavaren/print_label/releases?per_page=30')
    .then((response) => {
        if (!response.ok) throw new Error('Versionslistan kunde inte hämtas.');
        return response.json();
    })
    .then((releases) => {
        const published = releases.filter((release) => !release.prerelease && !release.draft);
        const byTag = new Map(published.map((release) => [release.tag_name, release]));
        for (const tag of byTag.keys()) version.add(new Option(tag, tag));
        version.addEventListener('change', () => {
            const release = byTag.get(version.value);
            const files = new Set(release?.assets.map((asset) => asset.name));
            const base = release ? `download/${encodeURIComponent(release.tag_name)}` : 'latest/download';
            for (const link of downloads) {
                const file = link.dataset.file;
                link.hidden = Boolean(release && (file === 'Installera-Print-Label.zip' || !files.has(file)));
                link.href = `${releasesUrl}/${base}/${file}`;
            }
            releaseNotes.href = release ? `${releasesUrl}/tag/${encodeURIComponent(release.tag_name)}`
                : `${releasesUrl}/latest`;
        });
    })
    .catch(() => {
        status.textContent = 'Versionslistan kunde inte hämtas. Länkarna till senaste versionen fungerar fortfarande.';
        status.hidden = false;
    });
