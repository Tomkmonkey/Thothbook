/**
 * 生成一本用于自检的示例 EPUB（仅开发用）
 */
import JSZip from 'jszip'
import fs from 'node:fs'
import path from 'node:path'

const chapters = [
  {
    title: '第一章 · 雾中的灯塔',
    paras: [
      '海雾在清晨五点漫过堤岸，像一层被谁轻轻推开的白色棉被。林听站在灯塔下，听见自己的呼吸与潮声叠在一起。她已经很久没有在这么早的时候醒着了，久到几乎忘记清晨的空气是什么味道——微咸，带着一点铁锈与海藻的腥气。',
      '灯塔的门没有锁。铁门被推开时发出一声悠长的呻吟，惊起了檐下的两只海鸟。她顺着旋转楼梯往上走，台阶上的铜钉被磨得发亮，像一串沉默的标点，把一个又一个年份隔开。',
      '「你来了。」顶层的男人没有回头。他的声音很轻，却在这间圆形的屋子里显得格外清晰，「我一直在等一个愿意听的人。」',
      '林听没有说话。她把手放在冰冷的栏杆上，看着雾里若隐若现的船影。那些船像是从另一个时代驶来的，缓慢、固执，带着一身旧梦。',
      '男人从抽屉里取出一台老式录音机，按下播放键。磁带转动的沙沙声里，有一个女人的声音在念一封没有寄出的信。她说：如果你听见这段话，说明雾已经散了。',
    ],
  },
  {
    title: '第二章 · 磁带里的名字',
    paras: [
      '那封信没有落款。女人的声音在第三段时忽然停顿，像是被什么打断，又像是想起了不该想起的事。林听把音量调大了一点，磁带底噪随之涌上来，像远处的浪。',
      '「她叫沈砚。」男人说，「二十三年前，她在这座灯塔上住了整个冬天。每天早上录一段话，说等春天来了就寄出去。」',
      '「后来呢？」',
      '「后来春天来了，她没有寄。」男人笑了一下，那笑容里没有多少悲伤，更多的是一种被时间磨平的钝感，「她说，有些话一旦说出口，就不再属于自己了。」',
      '林听在笔记本上写下「沈砚」两个字，笔尖在纸上停顿了很久。窗外，雾开始变薄，光以一种几乎察觉不到的速度渗进来，把屋子里的物件一件件擦亮。',
      '她忽然意识到，自己之所以来这里，并不只是为了做一期关于灯塔的节目。她想找到那个声音，想问它一句：那些没有说出口的话，最后都去了哪里。',
    ],
  },
  {
    title: '第三章 · 潮汐表',
    paras: [
      '灯塔下层有一间储物室，堆满了旧潮汐表和铁皮箱子。林听蹲在地上翻了整整一个下午，指尖沾满灰尘。她找到了一本硬皮笔记，扉页上写着一行小字：给愿意听的人。',
      '笔记里记的不是潮汐，而是声音。每一天的风向、浪高、海鸟的数量，以及一段被录下来的话。字迹从最初的工整逐渐变得潦草，最后几页几乎是用力刻上去的。',
      '「十一月十七日，北风，浪高两米。今天我说了一句话，说完就后悔了。我把磁带倒回去，想把它洗掉，可是录音机坏了。」',
      '「十一月二十日，晴。修好了录音机。我没有洗掉那句话。我想，也许有一天会有人听见。」',
      '林听合上笔记，听见头顶传来脚步声。男人站在楼梯口，手里拿着两只搪瓷杯，热气在冷空气里散开。「喝茶吗？」他问，「故事还长。」',
    ],
  },
  {
    title: '第四章 · 雾散之后',
    paras: [
      '节目在冬至那天播出。林听把沈砚的声音放在开头，没有做任何处理，连磁带转动的杂音都保留了下来。导播在耳机里问她要不要降噪，她说不用。',
      '有听众留言说，听见那段录音的时候，正在开车经过一座跨海大桥，忽然就把车停在了应急车道上，哭了很久。也有人说，那声音像自己母亲年轻时的样子。',
      '一个月后，林听收到一个没有寄件人的包裹。里面是那台老式录音机和一盒新磁带。磁带上贴着标签，写着三个字：谢谢你。',
      '她把磁带放进录音机，按下播放键。这一次，是男人的声音。他说，沈砚在春天离开之后，每年冬天都会寄一盒磁带回来，一直寄到去年。今年没有寄。',
      '「所以我知道，雾该散了。」他说。',
      '林听关掉录音机，走到窗前。海面上没有雾，阳光把水面切成无数细碎的镜片。她想起笔记扉页上的那行字，忽然明白，所谓听书，不过是有人愿意替你，把那些说不出口的话，好好地念完。',
    ],
  },
]

function xhtml(title, paras) {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN" lang="zh-CN">
<head><meta charset="utf-8"/><title>${title}</title><link rel="stylesheet" href="style.css" type="text/css"/></head>
<body>
  <section>
    <h2>${title}</h2>
    ${paras.map((p) => `<p>${p}</p>`).join('\n    ')}
  </section>
</body>
</html>`
}

const zip = new JSZip()
zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
zip.file(
  'META-INF/container.xml',
  `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`
)

const manifestItems = chapters
  .map((c, i) => `<item id="c${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`)
  .join('\n    ')
const spineItems = chapters.map((c, i) => `<itemref idref="c${i + 1}"/>`).join('\n    ')
const navItems = chapters.map((c, i) => `<li><a href="ch${i + 1}.xhtml">${c.title}</a></li>`).join('\n      ')

zip.file(
  'OEBPS/content.opf',
  `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:uuid:tingshu-guai-demo</dc:identifier>
    <dc:title>雾散之后</dc:title>
    <dc:creator>听书怪示例</dc:creator>
    <dc:language>zh-CN</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="style.css" media-type="text/css"/>
    ${manifestItems}
  </manifest>
  <spine toc="nav">
    ${spineItems}
  </spine>
</package>`
)

zip.file(
  'OEBPS/nav.xhtml',
  `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><meta charset="utf-8"/><title>目录</title></head>
<body><nav epub:type="toc" id="toc"><h1>目录</h1><ol>
      ${navItems}
    </ol></nav></body></html>`
)

zip.file('OEBPS/style.css', 'body{font-family:serif;line-height:1.8}p{text-indent:2em;margin:0 0 1em}')

chapters.forEach((c, i) => zip.file(`OEBPS/ch${i + 1}.xhtml`, xhtml(c.title, c.paras)))

const out = path.resolve('sample/雾散之后.epub')
fs.mkdirSync(path.dirname(out), { recursive: true })
const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
fs.writeFileSync(out, buf)
console.log('written', out, buf.length)
