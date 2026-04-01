async function animeLibToShikimori() {
    console.log("=== AnimeLib to Shikimori Parser ===\n");
    
    const API_ENDPOINTS = [
        { name: "shikimori.one", url: "https://shikimori.one/api", timeout: 5000 },
        { name: "shikimori.io", url: "https://shikimori.io/api", timeout: 5000 }
    ];
    
    async function checkApiAvailability(api) {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), api.timeout);
            const response = await fetch(`${api.url}/animes?limit=1`, { signal: controller.signal });
            clearTimeout(timeoutId);
            if (response.ok) return { available: true, api: api.url };
        } catch (e) {}
        return { available: false };
    }
    
    let workingApi = null;
    for (const api of API_ENDPOINTS) {
        const result = await checkApiAvailability(api);
        if (result.available) {
            workingApi = result.api;
            break;
        }
    }
    
    if (workingApi) console.log(`✅ API: ${workingApi}\n`);
    else console.log("⚠️ API недоступны, работа без поиска ID\n");
    
    const statusMapping = {
        "Смотрю": "watching",
        "Запланировано": "planned",
        "Брошено": "dropped",
        "Просмотрено": "completed",
        "Любимые": "watching",
        "Пересматриваю": "rewatching",
        "Отложено": "on_hold"
    };
    
    const sections = [
        { name: "Смотрю", statusParam: 1 },
        { name: "Запланировано", statusParam: 2 },
        { name: "Брошено", statusParam: 4 },
        { name: "Просмотрено", statusParam: 3 },
        { name: "Любимые", statusParam: 5 },
        { name: "Пересматриваю", statusParam: 6 },
        { name: "Отложено", statusParam: 7 }
    ];
    
    function findButtonByText(text) {
        const items = document.querySelectorAll('.menu-item, .tabs-item');
        for (const item of items) {
            const textEl = item.querySelector('.menu-item__text, .tabs-item__inner');
            let itemText = textEl ? textEl.innerText.trim() : item.innerText.trim();
            itemText = itemText.replace(/\d+$/, '').trim();
            if (itemText === text) return item;
        }
        return null;
    }
    
    function getActiveSection() {
        const active = document.querySelector('.menu-item.is-active, .tabs-item.is-active');
        if (active) {
            const textEl = active.querySelector('.menu-item__text, .tabs-item__inner');
            if (textEl) return textEl.innerText.trim().replace(/\d+$/, '').trim();
        }
        return null;
    }
    
    function simulateClick(element) {
        const events = ['mousedown', 'mouseup', 'click'];
        for (const type of events) {
            element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
        }
        element.click();
    }
    
    async function clickSectionTab(section) {
        if (getActiveSection() === section.name) return true;
        
        const button = findButtonByText(section.name);
        if (!button) return false;
        
        simulateClick(button);
        
        let attempts = 0;
        while (attempts < 20) {
            await new Promise(r => setTimeout(r, 500));
            if (button.classList.contains('is-active') || getActiveSection() === section.name) return true;
            attempts++;
        }
        return false;
    }
    
    async function waitForLoad() {
        return new Promise(resolve => {
            const check = setInterval(() => {
                if (document.querySelectorAll('a[href*="/anime/"]').length > 0) {
                    clearInterval(check);
                    setTimeout(resolve, 1000);
                }
            }, 500);
            setTimeout(() => { clearInterval(check); resolve(); }, 10000);
        });
    }
    
    async function smartScroll() {
        function getAnimeCount() {
            const links = document.querySelectorAll('a[href*="/anime/"]');
            const unique = new Set();
            links.forEach(l => { if (l.href) unique.add(l.href); });
            return unique.size;
        }
        
        function getTotalCount() {
            const el = document.querySelector('.menu-item.is-active .menu-item__icon, .tabs-item.is-active .tabs-item__inner small');
            if (el) return parseInt(el.innerText.replace(/\D/g, '')) || null;
            return null;
        }
        
        const total = getTotalCount();
        if (total) console.log(`   Всего: ${total} тайтлов`);
        
        let prevCount = 0;
        let noNewCount = 0;
        let attempts = 0;
        
        while (attempts < 20 && noNewCount < 5) {
            window.scrollTo(0, document.body.scrollHeight);
            await new Promise(r => setTimeout(r, 1500));
            
            const currentCount = getAnimeCount();
            if (total && currentCount >= total) break;
            
            if (currentCount === prevCount) noNewCount++;
            else noNewCount = 0;
            
            prevCount = currentCount;
            attempts++;
        }
        
        window.scrollTo(0, 0);
        await new Promise(r => setTimeout(r, 500));
        window.scrollTo(0, document.body.scrollHeight);
        
        return getAnimeCount();
    }
    
    function collectAnime() {
        const animes = new Map();
        const links = document.querySelectorAll('a[href*="/anime/"]');
        
        for (const link of links) {
            const url = link.href;
            if (!url) continue;
            
            const idMatch = url.match(/\/anime\/(\d+)/);
            if (!idMatch) continue;
            
            if (animes.has(idMatch[1])) continue;
            
            let title = '';
            let titleRu = '';
            
            const card = link.closest('.anime-item, .bookmark-item, [class*="anime"]');
            if (card) {
                const ru = card.querySelector('[class*="ru"], [class*="rus"]');
                if (ru) titleRu = ru.innerText.trim();
                const orig = card.querySelector('h3, h4, [class*="original"]');
                if (orig) title = orig.innerText.trim();
            }
            
            if (!title) {
                title = link.innerText.trim();
                title = title.replace(/Смотреть|Серия|Эпизод|\d+/g, '').trim();
            }
            
            if (title || titleRu) {
                animes.set(idMatch[1], {
                    source_id: idMatch[1],
                    title: title || titleRu,
                    title_ru: titleRu || title
                });
            }
        }
        
        return Array.from(animes.values());
    }
    
    async function searchShikimori(title, retry = 0) {
        if (!workingApi || !title || title.length < 2) return null;
        if (retry > 3) return null;
        
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5000);
            const response = await fetch(`${workingApi}/animes?search=${encodeURIComponent(title)}&limit=1`, { signal: controller.signal });
            clearTimeout(timeoutId);
            
            if (response.status === 429) {
                await new Promise(r => setTimeout(r, 5000 * (retry + 1)));
                return searchShikimori(title, retry + 1);
            }
            
            if (!response.ok) return null;
            
            const data = await response.json();
            if (data && data[0]) {
                return { id: data[0].id, name: data[0].name, russian: data[0].russian };
            }
        } catch(e) {}
        return null;
    }
    
    async function processSection(section) {
        console.log(`\n📚 ${section.name}`);
        
        if (!await clickSectionTab(section)) {
            console.log(`   ❌ Ошибка переключения`);
            return [];
        }
        
        await waitForLoad();
        await new Promise(r => setTimeout(r, 2000));
        await smartScroll();
        
        const items = collectAnime();
        console.log(`   📖 Найдено: ${items.length} тайтлов`);
        
        if (items.length === 0) return [];
        
        const results = [];
        
        if (workingApi) {
            let found = 0;
            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                console.log(`   [${i+1}/${items.length}] ${item.title.substring(0, 40)}`);
                
                let data = await searchShikimori(item.title_ru);
                if (!data) data = await searchShikimori(item.title);
                
                if (data) {
                    results.push({
                        target_title: data.name,
                        target_title_ru: data.russian || item.title_ru,
                        target_id: data.id,
                        target_type: "Anime",
                        score: 0,
                        status: statusMapping[section.name],
                        rewatches: section.name === "Пересматриваю" ? 1 : 0,
                        episodes: 0,
                        text: `# Source ID: ${item.source_id}`
                    });
                    found++;
                } else {
                    results.push({
                        target_title: item.title,
                        target_title_ru: item.title_ru,
                        target_id: null,
                        target_type: "Anime",
                        score: 0,
                        status: statusMapping[section.name],
                        rewatches: section.name === "Пересматриваю" ? 1 : 0,
                        episodes: 0,
                        text: `# Не найдено на Shikimori\nSource ID: ${item.source_id}`
                    });
                }
                await new Promise(r => setTimeout(r, 800));
            }
            console.log(`   ✅ Найдено ID: ${found}/${items.length}`);
        } else {
            for (const item of items) {
                results.push({
                    target_title: item.title,
                    target_title_ru: item.title_ru,
                    target_id: null,
                    target_type: "Anime",
                    score: 0,
                    status: statusMapping[section.name],
                    rewatches: section.name === "Пересматриваю" ? 1 : 0,
                    episodes: 0,
                    text: `# Source ID: ${item.source_id}`
                });
            }
        }
        
        return results;
    }
    
    if (!window.location.href.includes('/user/')) {
        console.log("❌ Запустите на странице: https://animelib.org/ru/user/ТВОЙ_ID/bookmarks");
        return;
    }
    
    await waitForLoad();
    console.log("🚀 Начинаю сбор...\n");
    
    const allResults = [];
    let total = 0;
    let found = 0;
    
    for (const section of sections) {
        const results = await processSection(section);
        allResults.push(...results);
        total += results.length;
        found += results.filter(r => r.target_id).length;
        
        if (section !== sections[sections.length - 1]) {
            await new Promise(r => setTimeout(r, 3000));
        }
    }
    
    const filename = `shikimori_anime_import_${new Date().toISOString().slice(0,19).replace(/:/g, '-')}.json`;
    const dataStr = JSON.stringify(allResults, null, 2);
    const link = document.createElement('a');
    link.setAttribute('href', 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr));
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    console.log("\n" + "=".repeat(50));
    console.log(`📊 Всего: ${total} тайтлов`);
    if (workingApi) console.log(`✅ Найдено ID: ${found}`);
    console.log(`📁 Файл: ${filename}`);
    console.log("=".repeat(50));
}

animeLibToShikimori();