/* Locate the four groups of five bubbles using their spacing on the printed card. */
function locateCard(image, width, height) {
  return detectBubbleGrid(image, width, height, false)
    || detectBubbleGrid(image, width, height, true);
}

function detectBubbleGrid(image, width, height, faintPrint) {
  // Thin outlines on grayscale copies can have fewer connected dark pixels.
  const contrast = faintPrint ? .89 : .83;
  const minimumInk = faintPrint ? .12 : .18;
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = (77 * image[4*i] + 150 * image[4*i+1] + 29 * image[4*i+2]) >> 8;
  }
  const stride = width + 1;
  const sum = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[y*width+x];
      sum[(y+1)*stride+x+1] = sum[y*stride+x+1]+row;
    }
  }
  const radius = Math.max(9, Math.round(width/38));
  const mask = new Uint8Array(gray.length);
  for (let y = 0; y < height; y++) {
    const top = Math.max(0,y-radius), bottom = Math.min(height,y+radius+1);
    for (let x = 0; x < width; x++) {
      const left = Math.max(0,x-radius), right = Math.min(width,x+radius+1);
      const avg = (sum[bottom*stride+right]-sum[bottom*stride+left]-sum[top*stride+right]+sum[top*stride+left])/((bottom-top)*(right-left));
      if (gray[y*width+x] < avg*contrast-3) mask[y*width+x] = 1;
    }
  }
  const dots = [], queue = new Int32Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    let left=width, right=0, top=height, bottom=0, end=1;
    queue[0]=i; mask[i]=0;
    for (let n=0; n<end; n++) {
      const p=queue[n], x=p%width, y=(p-x)/width;
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      for (let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){
        if(x+dx<0||x+dx>=width||y+dy<0||y+dy>=height) continue;
        const q=p+dy*width+dx;
        if(mask[q]) {mask[q]=0;queue[end++]=q;}
      }
    }
    const w=right-left+1,h=bottom-top+1;
    if(w>=Math.max(5,width/170)&&w<width/15&&h/w>.70&&h/w<1.38&&end>w*h*minimumInk)
      dots.push({x:(left+right)/2,y:(top+bottom)/2,w});
  }
  if (dots.length>1600) return null;
  const buckets = new Map(), cell=12;
  const key=(x,y)=>y*1024+x;
  for(const d of dots){
    const k=key(Math.floor(d.x/cell),Math.floor(d.y/cell));
    if(!buckets.has(k))buckets.set(k,[]);
    buckets.get(k).push(d);
  }
  function near(x,y,tolerance,size){
    let best=null, distance=tolerance*tolerance;
    for(let cy=Math.floor((y-tolerance)/cell);cy<=Math.floor((y+tolerance)/cell);cy++)
      for(let cx=Math.floor((x-tolerance)/cell);cx<=Math.floor((x+tolerance)/cell);cx++)
        for(const d of buckets.get(key(cx,cy))||[]){
          if(d.w<size*.65||d.w>size*1.55)continue;
          const delta=(d.x-x)**2+(d.y-y)**2;
          if(delta<distance){best=d;distance=delta;}
        }
    return best;
  }
  let best=null;
  const groups=[0,1,2,3,4,7.05,8.05,9.05,10.05,11.05,14.1,15.1,16.1,17.1,18.1,21.15,22.15,23.15,24.15,25.15];
  // Start from neighboring circles and identify a row spanning all four groups.
  for(const a of dots) for(const b of dots){
    const rawDx=b.x-a.x,rawDy=b.y-a.y;
    if(rawDx<a.w*.80||rawDx>a.w*1.90||Math.abs(rawDy)>rawDx*.34)continue;
    for(const adjust of [-.08,-.04,0,.02,.04,.06,.08,.10,.12]) for(const tilt of [-.08,-.04,0,.04,.08]){
    const dx=rawDx*(1+adjust),dy=rawDy+dx*tilt;
    if(dx<a.w*.88||dx>a.w*1.85||Math.abs(dy)>dx*.32||Math.abs(b.w-a.w)>a.w*.42)continue;
    if(a.x+dx*25.15>width+dx*.5||dx<width/95)continue;
    let votes=0;
    for(const j of groups)if(near(a.x+j*dx,a.y+j*dy,dx*(.35+j*.009),a.w)) votes++;
    if(votes<15)continue;
    for(const c of dots){
      for(const skew of [-.15,0,.15]){
      const vx=c.x-a.x+dx*skew,vy=c.y-a.y;
      if(vy<dx*.85||vy>dx*1.85||Math.abs(vx)>dx*.50||Math.abs(c.w-a.w)>a.w*.46)continue;
      const matches=[], rows=[0,0,0,0,0], cols=[0,0,0,0];
      let residual=0;const used=new Set();
      for(let r=0;r<5;r++)for(let j=0;j<20;j++){
        const x=a.x+groups[j]*dx+r*vx,y=a.y+groups[j]*dy+r*vy;
        const hit=near(x,y,dx*(.35+groups[j]*.008+r*.035),a.w);
        if(!hit||used.has(hit))continue;
        used.add(hit);
        matches.push([groups[j],r,hit]);rows[r]++;cols[Math.floor(j/5)]++;
        residual+=Math.hypot(hit.x-x,hit.y-y)/dx;
      }
      const score=matches.length-residual*.7;
      if(rows.some(v=>v<12)||cols.some(v=>v<15)||matches.length<85||best&&score<=best.score)continue;
      best={matches,score};
      }
    }
  }
  }
  if(!best)return null;
  // Fit a bilinear surface, then project its four corners into the original image.
  const matrix=Array.from({length:4},()=>Array(6).fill(0));
  for(const [j,r,d] of best.matches){
    const u=j/25.15,v=r/4,t=[1,u,v,u*v];
    for(let k=0;k<4;k++)for(let l=0;l<6;l++)
      matrix[k][l]+=t[k]*(l<4?t[l]:l===4?d.x:d.y);
  }
  for(let k=0;k<4;k++){
    const pivot=matrix[k][k];
    if(Math.abs(pivot)<1e-6)return null;
    matrix[k]=matrix[k].map(value=>value/pivot);
    for(let r=0;r<4;r++)if(r!==k){
      const factor=matrix[r][k];
      matrix[r]=matrix[r].map((value,l)=>value-factor*matrix[k][l]);
    }
  }
  return [[0,0],[1,0],[1,1],[0,1]].map(([u,v])=>
    [4,5].map(k=>matrix[0][k]+u*matrix[1][k]+v*matrix[2][k]+u*v*matrix[3][k]));
}

