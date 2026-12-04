const fs=require('fs'),path=require('path'),jpeg=require('jpeg-js'),{PNG}=require('pngjs');
const img=jpeg.decode(fs.readFileSync(path.join(__dirname,'..','assets','source','tiles.jpg')),{useTArray:true});
const OUT=path.join(__dirname,'..','assets','sprites');
function tile(name,x0,y0,x1,y1,dark=1){
  const w=x1-x0,h=y1-y0,png=new PNG({width:16,height:16});
  for(let ty=0;ty<16;ty++)for(let tx=0;tx<16;tx++){
    const ax=x0+Math.floor(tx*w/16),bx=x0+Math.max(Math.floor((tx+1)*w/16),Math.floor(tx*w/16)+1);
    const ay=y0+Math.floor(ty*h/16),by=y0+Math.max(Math.floor((ty+1)*h/16),Math.floor(ty*h/16)+1);
    let r=0,g=0,b=0,n=0;
    for(let y=ay;y<by;y++)for(let x=ax;x<bx;x++){const i=(y*img.width+x)*4;r+=img.data[i];g+=img.data[i+1];b+=img.data[i+2];n++}
    const o=(ty*16+tx)*4;png.data[o]=r/n*dark;png.data[o+1]=g/n*dark;png.data[o+2]=b/n*dark;png.data[o+3]=255;
  }
  fs.writeFileSync(path.join(OUT,name+'.png'),PNG.sync.write(png));
}
const m=10;
// row 1 ground: x cells, y 0..140
const cx=[[0,170],[172,340],[342,512],[514,682],[684,852],[854,1024]];
['grass0','grass1','grass2','grass3','dirt0','dirt1'].forEach((n,i)=>tile('tile_'+n,cx[i][0]+m,0+m,cx[i][1]-m,140-m));
// row 5 extras
const r5=[[344,512],[514,682],[684,852],[854,1024]];
['transition','moss','leaves','mud'].forEach((n,i)=>tile('tile_'+n,r5[i][0]+m,414+m,r5[i][1]-m,571-m));
// ripple frames: y 342..410, 3 cells
[[514,682],[684,852],[854,1024]].forEach((c,i)=>{const mid=(c[0]+c[1])>>1;tile('tile_water'+i,mid-31,346,mid+31,408)});
tile('tile_water_plain',182,250,330,326);
console.log('ok');

