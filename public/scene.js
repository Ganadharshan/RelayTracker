// Start page drawing: pointer depth and window lights. CSS handles the entrance.
(() => {
    const scene = document.querySelector('.scene')
    if (!scene) return
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)')

    // One light per window. The numbers match the facade pattern's grid.
    const lights = []
    scene.querySelectorAll('[data-lights]').forEach(group => {
        const [left, floors] = group.dataset.lights.split(',').map(Number)
        for (let floor = 0; floor < floors; floor++) for (let column = 0; column < 3; column++) {
            const light = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
            for (const [name, value] of Object.entries({x: left + column * 42, y: floor * 44, width: 42, height: 44})) light.setAttribute(name, value)
            group.append(light)
            lights.push(light)
        }
    })
    const lit = []
    function change() {
        const free = lights.filter(light => !lit.includes(light))
        const next = free[Math.floor(Math.random() * free.length)]
        next.classList.add('on')
        lit.push(next)
        if (lit.length > 9) lit.shift().classList.remove('on')
    }
    for (let i = 0; i < 6; i++) setTimeout(change, still?.matches ? 0 : 1700 + i * 220)
    const timer = setInterval(() => {
        if (!scene.isConnected) return clearInterval(timer)
        if (!still?.matches && !document.hidden) change()
    }, 1100)

    let aim = [0, 0], now = [0, 0], moving = false
    function settle() {
        now = now.map((value, i) => value + (aim[i] - value) * .07)
        scene.style.setProperty('--x', now[0].toFixed(4))
        scene.style.setProperty('--y', now[1].toFixed(4))
        moving = scene.isConnected && now.some((value, i) => Math.abs(aim[i] - value) > .001)
        if (moving) requestAnimationFrame(settle)
    }
    document.addEventListener('pointermove', e => {
        if (e.pointerType !== 'mouse' || still?.matches || !scene.isConnected) return
        aim = [e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1]
        if (!moving) {
            moving = true
            requestAnimationFrame(settle)
        }
    }, {passive: true})
})()
