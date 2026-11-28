import{a as Bt,b as o,c as h}from"./chunks/chunk-MOKLWFPB.js";import{a as Gt,b as rn,c as on,d as _}from"./chunks/chunk-I4QK2PDP.js";import{a as jt,b as Kt,c as Qt,d as Yt,e as Xt,g as en,h as tn,i as nn}from"./chunks/chunk-U2KT3APN.js";import{a as L}from"./chunks/chunk-QNWYIMP4.js";import{c as $t}from"./chunks/chunk-GLVCZWKO.js";import{$ as Zt,A as Pt,C as Ot,D as Rt,E as Dt,G as K,J as Ft,K as Vt,L as Be,M as $e,N as zt,O as Wt,P as _t,U as Ut,X as Fe,Y as Ve,Z as Jt,b as M,c as ue,d as Ie,f,g as vt,h as bt,j as Tt,k as Mt,l as kt,n as At,o as W,p as Ht,t as me,w as Re,x as De,y as It,z as Nt}from"./chunks/chunk-EYJZAAR2.js";import"./chunks/chunk-2UNI7RJY.js";import{a as qt}from"./chunks/chunk-ZELSJ4IF.js";import{A as St,D as Oe,F as Ct,G as Lt,p as Ne,s as yt,t as pe,u as Pe,v as Et,x as wt,y as xt}from"./chunks/chunk-7YT265GX.js";import"./chunks/chunk-AYUEJA5Y.js";import"./chunks/chunk-ZGUFJBRZ.js";import"./chunks/chunk-R7ATDDXR.js";import"./chunks/chunk-CHV42DX6.js";import"./chunks/chunk-TPSF3UML.js";import"./chunks/chunk-W2EK2FYZ.js";import"./chunks/chunk-7XKTM5TI.js";import{B as le,C as de,L as z,N as ce,P as O,Q as gt,fa as R,m as V,n as E,o as pt,s as mt,t as se,u as ae,v as ht,w as ft}from"./chunks/chunk-3Y5HKLOV.js";import{a as ut,m as H,p as ie,r as re,w as oe}from"./chunks/chunk-6ZSA7TA4.js";import"./chunks/chunk-ZJ56L73P.js";function sn(t){let e=Re(t);if(e.length===0)return[];let n=Pt(t,e),i=Nt(e),r=[0],s=[];for(let l=0;l<e.length;l+=1){let d=e[l],a=i[l];r[a]=(r[a]??0)+1;for(let v=a+1;v<r.length;v+=1)r[v]=0;let c=t.indexOf(`
`,d.contentFrom);c===-1&&(c=t.length);let p=t.slice(d.contentFrom,c).replace(/\r$/,""),u=It(n,r,a),m=n.spaceAfter?" ":"",g=De(p);if(g){let v=p.slice(g.length).match(/^[ \t]+/)?.[0].length??0,y=g.length+v,C=p.slice(y).length>0?`${u}${m}`:u;s.push({from:d.contentFrom,to:d.contentFrom+y,insert:C})}else{let v=p?`${u}${m}`:u;s.push({from:d.contentFrom,to:d.contentFrom,insert:v})}}return s}function an(t){let e=Re(t),n=[];for(let i of e){let r=t.indexOf(`
`,i.contentFrom);r===-1&&(r=t.length);let s=t.slice(i.contentFrom,r).replace(/\r$/,""),l=0;for(;;){let d=De(s.slice(l));if(!d||l>0&&!/^[Qq]$/.test(d.format.open))break;l+=d.length,l+=s.slice(l).match(/^[ \t\u3000]+/)?.[0].length??0}l!==0&&n.push({from:i.contentFrom,to:i.contentFrom+l,insert:""})}return n}var ze=["rgba(235, 131, 131, 0.5)","rgba(174, 154, 203, 0.5)","rgba(125, 181, 205, 0.5)","rgba(113, 167, 150, 0.5)","rgba(220, 191, 97, 0.5)","rgba(221, 163, 106, 0.5)"];function ln(t){let e=t.split(/\r?\n/),n=ut.of(e),i=W.parser.parse(new ce(n)),r=Ot(i,(m,g)=>n.sliceString(m,g)),s=new Map;for(let[m,g]of r)g&&s.set(n.lineAt(m).number,g);let l=[],d=[],a=new Map,c=!1,p="",u=0;for(let m=0;m<e.length;m+=1){let g=e[m],v=g.match(/^\s{0,3}(```+|~~~+)/);if(v){let x=v[1][0],w=v[1].length;c?x===p&&w>=u&&(c=!1,p="",u=0):(c=!0,p=x,u=w);continue}if(c)continue;let y=g.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);if(y){he(l,d,a,y[1].length,fe(y[2]),m+1,s.get(m+1));continue}let S=e[m+1],C=S&&/^\s*=+\s*$/.test(S)?1:S&&/^\s*-+\s*$/.test(S)?2:0;if(C>0){let x=fe(g);x&&he(l,d,a,C,x,m+1),m+=1}}return l}function he(t,e,n,i,r,s,l){if(!r)return;for(;e.length>0&&e[e.length-1].level>=i;)e.pop();let a=`${e.map(u=>u.id).join("/")}|${i}`,c=(n.get(a)??0)+1;n.set(a,c);let p={id:`${a}|${c}|${s}`,level:i,text:r,displayNumber:l,line:s,children:[]};e.length===0?t.push(p):e[e.length-1].children.push(p),e.push(p)}function fe(t){return t.replace(/<\/?[a-zA-Z][^>]*>/g,"").replace(/\s+#+\s*$/,"").replace(/\[(.*?)\]\((.*?)\)/g,"$1").replace(/[`*_~]/g,"").replace(/\s+/g," ").trim()}function dn(t){let e=t.contentEl.scrollTop,n=t.contentEl.scrollLeft;if(t.hideTooltip(),t.activeNodeId=t.findActiveNodeId(t.nodes,t.activeLine),t.nodes.length===0){t.contentEl.innerHTML='<div class="outline-empty">\u6807\u9898\u5927\u7EB2</div>',t.panelEl.classList.add("is-empty"),t.updateActionBarState(),t.restoreScrollPosition(e,n);return}t.panelEl.classList.remove("is-empty");let i=t.findActiveNodeId(t.nodes,t.activeLine),r=t.renderNodes(t.nodes,i);t.contentEl.innerHTML=`<div class="outline-tree" role="tree">${r}</div>`,t.updateActionBarState(),t.restoreScrollPosition(e,n)}function cn(t,e,n){return e.map(i=>{let r=i.displayNumber?`${i.displayNumber} ${i.text}`:i.text,s=t.escapeHtml(r),l=(i.level-1)%ze.length,d=ze[l],a=t.collapsedNodeIds.has(i.id),c=i.children.length>0,p=i.id===n,u=c?t.buildToggleIcon(a):"",m=t.buildIndentGuides(i.level),g=c&&!a?`<div class="outline-children">${t.renderNodes(i.children,n)}</div>`:"";return`
                <div
                    class="outline-item"
                    data-node-id="${t.escapeHtml(i.id)}"
                    data-level="${i.level}"
                    style="--outline-accent: ${d}; --outline-indent: ${Math.max(0,i.level-1)*8}px;"
                >
                    <div
                        class="outline-row"
                        data-outline-action="jump"
                        data-level="${i.level}"
                        data-line="${i.line}"
                        data-outline-title="${s}"
                        data-active="${p?"true":"false"}"
                        role="button"
                        tabindex="0"
                        aria-label="\u8DF3\u8F6C\u5230\u7B2C ${i.line} \u884C\uFF1A${s}"
                    >
                        <span
                            class="outline-toggle${c?"":" outline-toggle-spacer"}"
                            data-outline-action="toggle"
                            data-node-id="${i.id}"
                            data-collapsed="${a?"true":"false"}"
                            aria-hidden="true"
                        >${u}</span>
                        ${m}
                        <span class="outline-label">${s}</span>
                        <span class="outline-meta">${t.escapeHtml(t.metaLabel(i.line))}</span>
                    </div>
                    ${g}
                </div>
            `}).join("")}function un(t,e,n){let i=null,r=s=>{for(let l of s)l.line<=n&&(i=l),l.children.length>0&&l.line<=n&&r(l.children)};return r(e),i?.id??null}function pn(t){let e=t.findActiveNodeId(t.nodes,t.activeLine);if(t.activeNodeId===e||(t.activeNodeId&&t.contentEl.querySelector(`[data-node-id="${CSS.escape(t.activeNodeId)}"] > .outline-row`)?.setAttribute("data-active","false"),t.activeNodeId=e,!t.activeNodeId))return;let n=t.contentEl.querySelector(`[data-node-id="${CSS.escape(t.activeNodeId)}"] > .outline-row`);n?.setAttribute("data-active","true"),n?.scrollIntoView({block:"nearest",inline:"nearest"})}function mn(t,e){return`
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" style="transform: rotate(${e?"0deg":"90deg"}); transform-origin: 50% 50%;">
            <path d="M5.5 3.5L10 8l-4.5 4.5-.7-.7L8.6 8 4.8 4.2z"></path>
        </svg>
    `}function hn(t,e){if(!f.getBoolean("outlineGuides"))return"";let n=Math.max(0,e-1);return n===0?"":`
        <span class="outline-guides" aria-hidden="true">
            ${Array.from({length:n},(i,r)=>`<span class="outline-guide${r===n-1?" is-last":""}"></span>`).join("")}
        </span>
    `}function fn(t){let e=t.panelEl.querySelector("#outline-actions");if(e)return e;let n=document.createElement("div");return n.id="outline-actions",n.className="outline-actions",t.panelEl.appendChild(n),n}function gn(t,e,n){let i=t.panelEl.querySelector(`button[data-outline-action="${e}"]`);if(i)return i;let r=document.createElement("button");return r.type="button",r.className="outline-action-btn",r.setAttribute("data-outline-action",e),r.setAttribute("aria-label",n),r.setAttribute("title",n),r.innerHTML=`<span class="outline-action-icon" aria-hidden="true">${t.buildActionGlyph(e)}</span>`,t.actionBarEl.appendChild(r),r}function vn(t,e){if(e==="add-numbering"||e==="remove-numbering")return`
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <g fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
                    <path d="M6 4h7.5M6 8h7.5M6 12h7.5"></path>
                    ${e==="remove-numbering"?'<path d="M2.2 14L13.8 2" stroke-width="1.5"></path>':""}
                </g>
                <g fill="currentColor" font-family="var(--vscode-editor-font-family, monospace)" font-size="4.6">
                    <text x="1.1" y="5.7">1</text>
                    <text x="1.1" y="9.7">2</text>
                    <text x="1.1" y="13.7">3</text>
                </g>
            </svg>
        `;let n={"collapse-all":"M3.5 8h9","expand-all":"M3.5 8h9M8 3.5v9"};return`
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="${n[e]??n["expand-all"]}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"></path>
        </svg>
    `}function bn(t){let e=t.panelEl.querySelector("#outline-tooltip");if(e)return e;let n=document.createElement("div");return n.id="outline-tooltip",n.className="outline-tooltip",n.setAttribute("role","tooltip"),n.setAttribute("aria-hidden","true"),t.panelEl.appendChild(n),n}function yn(t,e,n,i){let r=e.getAttribute("data-outline-title")?.trim()??"";r&&(t.cancelTooltipTimer(),t.hoveredRowEl=e,t.hoveredTitle=r,t.hoveredClientX=n,t.hoveredClientY=i,t.hoverTimer=window.setTimeout(()=>{t.hoveredRowEl===e&&t.showTooltip(e,r,n,i)},500))}function En(t){t.hoverTimer!==null&&(window.clearTimeout(t.hoverTimer),t.hoverTimer=null)}function wn(t,e,n,i,r){t.tooltipEl.textContent=n,t.tooltipEl.dataset.visible="true",t.tooltipEl.setAttribute("aria-hidden","false"),t.tooltipEl.style.visibility="hidden",window.requestAnimationFrame(()=>{t.hoveredRowEl!==e||t.hoveredTitle!==n||(t.positionTooltip(i,r),t.tooltipEl.style.visibility="visible")})}function xn(t,e,n){let i=t.panelEl.getBoundingClientRect(),r=t.tooltipEl.getBoundingClientRect(),s=e-i.left,l=n-i.top,d=8,a=8,c=s-r.width-d,p=l+d;c=Math.max(a,Math.min(c,i.width-r.width-a)),p=Math.max(a,Math.min(p,i.height-r.height-a)),t.tooltipEl.style.left=`${c}px`,t.tooltipEl.style.top=`${p}px`,t.tooltipEl.dataset.placement="cursor"}function Sn(t){t.cancelTooltipTimer(),t.hoveredRowEl=null,t.hoveredTitle="",t.tooltipEl.dataset.visible="false",t.tooltipEl.setAttribute("aria-hidden","true")}function Cn(t,e,n){t.contentEl.scrollTop=e,t.contentEl.scrollLeft=n,window.requestAnimationFrame(()=>{t.contentEl.scrollTop!==e&&(t.contentEl.scrollTop=e),t.contentEl.scrollLeft!==n&&(t.contentEl.scrollLeft=n)})}function Ln(t){let e=t.nodes.length>0;t.expandAllButtonEl.disabled=!e,t.collapseAllButtonEl.disabled=!e;let n=!e||!t.isEditable();t.addNumberingButtonEl.disabled=n,t.removeNumberingButtonEl.disabled=n}function Tn(t,e){return e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function Mn(t){t.resizerEl.addEventListener("pointerdown",t.handleResizerPointerDown),t.contentEl.addEventListener("click",t.handleContentClick),t.contentEl.addEventListener("keydown",t.handleContentKeyDown),t.contentEl.addEventListener("pointerover",t.handleContentPointerOver),t.contentEl.addEventListener("pointerout",t.handleContentPointerOut),t.contentEl.addEventListener("scroll",t.handleContentScroll,{passive:!0}),t.actionBarEl.addEventListener("click",t.handleActionBarClick)}var ge=class{panelEl;contentEl;resizerEl;actionBarEl;expandAllButtonEl;collapseAllButtonEl;addNumberingButtonEl;removeNumberingButtonEl;tooltipEl;onWidthChange;onNavigateToLine;isEditable;getDocument;onApplyHeadingEdits;width;outlineVisible=!0;nodes=[];activeNodeId=null;collapsedNodeIds=new Set;activeLine=1;metaProvider=null;dragging=!1;dragStartX=0;dragStartWidth=0;hoverTimer=null;hoveredRowEl=null;hoveredTitle="";hoveredClientX=0;hoveredClientY=0;constructor(e,n,i,r){this.panelEl=e,this.contentEl=n,this.resizerEl=i,this.onWidthChange=r.onWidthChange,this.onNavigateToLine=r.onNavigateToLine,this.isEditable=r.isEditable,this.getDocument=r.getDocument,this.onApplyHeadingEdits=r.onApplyHeadingEdits,this.width=this.clampWidth(r.initialWidth),this.actionBarEl=this.resolveActionBarElement(),this.expandAllButtonEl=this.resolveActionButton("expand-all","\u5C55\u5F00\u5168\u90E8"),this.collapseAllButtonEl=this.resolveActionButton("collapse-all","\u6536\u8D77\u5168\u90E8"),this.addNumberingButtonEl=this.resolveActionButton("add-numbering","\u6807\u9898\u7F16\u53F7"),this.removeNumberingButtonEl=this.resolveActionButton("remove-numbering","\u53D6\u6D88\u7F16\u53F7"),this.tooltipEl=this.resolveTooltipElement(),this.applyWidth(this.width),this.bindEvents(),this.updateActionBarState()}clampWidth(e){return Number.isFinite(e)?Math.min(520,Math.max(220,Math.round(e))):220}applyWidth(e){this.width=this.clampWidth(e),document.documentElement.style.setProperty("--livewritemd-outline-width",`${this.width}px`),this.panelEl.style.width=`${this.width}px`,this.panelEl.style.flexBasis=`${this.width}px`}handleResizerPointerDown=e=>{if(e.button!==0)return;e.preventDefault(),this.dragging=!0,this.dragStartX=e.clientX,this.dragStartWidth=this.width,this.resizerEl.dataset.dragging="true",document.body.classList.add("livewritemd-outline-resizing");let n=r=>{if(!this.dragging)return;let s=r.clientX-this.dragStartX;this.applyWidth(this.dragStartWidth-s)},i=r=>{this.dragging&&(this.dragging=!1,this.resizerEl.dataset.dragging="false",document.body.classList.remove("livewritemd-outline-resizing"),this.resizerEl.releasePointerCapture(r.pointerId),window.removeEventListener("pointermove",n),window.removeEventListener("pointerup",i),window.removeEventListener("pointercancel",i),this.onWidthChange(this.width))};this.resizerEl.setPointerCapture(e.pointerId),window.addEventListener("pointermove",n),window.addEventListener("pointerup",i),window.addEventListener("pointercancel",i)};handleContentClick=e=>{let n=e.target;if(!n)return;let i=n.closest('[data-outline-action="toggle"]');if(i){e.preventDefault(),e.stopPropagation();let d=i.getAttribute("data-node-id");d&&(this.collapsedNodeIds.has(d)?this.collapsedNodeIds.delete(d):this.collapsedNodeIds.add(d),this.render());return}let r=n.closest('[data-outline-action="jump"]');if(!r)return;let s=r.getAttribute("data-line"),l=Number.parseInt(s??"",10);Number.isFinite(l)&&this.onNavigateToLine(l)};handleContentKeyDown=e=>{let n=e.target;if(!n)return;let i=n.closest('[data-outline-action="jump"]');if(!i||e.key!=="Enter"&&e.key!==" ")return;e.preventDefault();let r=i.getAttribute("data-line"),s=Number.parseInt(r??"",10);Number.isFinite(s)&&this.onNavigateToLine(s)};handleContentPointerOver=e=>{let n=e.target;if(!n)return;let i=n.closest('[data-outline-action="jump"]');!i||i===this.hoveredRowEl||(this.hoveredClientX=e.clientX,this.hoveredClientY=e.clientY,this.scheduleTooltip(i,e.clientX,e.clientY))};handleContentPointerOut=e=>{let n=e.target;if(!n)return;let i=n.closest('[data-outline-action="jump"]'),r=e.relatedTarget;i&&r&&i.contains(r)||i&&i===this.hoveredRowEl&&this.hideTooltip()};handleContentScroll=()=>{this.hoveredRowEl&&this.hideTooltip()};handleActionBarClick=e=>{let n=e.target;if(!n)return;let i=n.closest("[data-outline-action]");if(!i)return;let r=i.getAttribute("data-outline-action");if(r==="add-numbering"||r==="remove-numbering"){if(!this.isEditable())return;let s=this.getDocument(),l=r==="add-numbering"?sn(s):an(s);l.length>0&&this.onApplyHeadingEdits(l);return}r==="expand-all"?this.expandAll():r==="collapse-all"&&this.collapseAll()};parseHeadings(e){return ln(e)}pushHeadingNode(e,n,i,r,s,l){return he(e,n,i,r,s,l)}normalizeHeadingText(e){return fe(e)}render(){return dn(this)}renderNodes(e,n){return cn(this,e,n)}findActiveNodeId(e,n){return un(this,e,n)}syncActiveState(){return pn(this)}buildToggleIcon(e){return mn(this,e)}buildIndentGuides(e){return hn(this,e)}resolveActionBarElement(){return fn(this)}resolveActionButton(e,n){return gn(this,e,n)}buildActionGlyph(e){return vn(this,e)}resolveTooltipElement(){return bn(this)}scheduleTooltip(e,n,i){return yn(this,e,n,i)}cancelTooltipTimer(){return En(this)}showTooltip(e,n,i,r){return wn(this,e,n,i,r)}positionTooltip(e,n){return xn(this,e,n)}hideTooltip(){return Sn(this)}restoreScrollPosition(e,n){return Cn(this,e,n)}updateActionBarState(){return Ln(this)}escapeHtml(e){return Tn(this,e)}bindEvents(){return Mn(this)}setContent(e,n){Number.isFinite(n??NaN)&&(this.activeLine=Math.floor(n)),this.nodes=this.parseHeadings(e),this.render()}setMetaProvider(e){this.metaProvider=e,this.render()}refresh(){this.render()}metaLabel(e){let n=this.metaProvider?.(e);return n&&n.length>0?n:String(e)}updateContent(e,n){this.setContent(e,n)}setWidth(e){this.applyWidth(e)}setVisible(e){let n=!!e;if(this.outlineVisible!==n){if(this.outlineVisible=n,n){this.panelEl.hidden=!1,this.panelEl.style.display="",this.panelEl.style.visibility="",this.panelEl.style.width="",this.panelEl.style.flexBasis="",this.panelEl.setAttribute("aria-hidden","false"),this.resizerEl.hidden=!1,this.resizerEl.style.display="",this.resizerEl.style.visibility="",this.resizerEl.setAttribute("aria-hidden","false"),this.applyWidth(this.width);return}this.panelEl.hidden=!0,this.panelEl.setAttribute("aria-hidden","true"),this.panelEl.style.display="none",this.panelEl.style.visibility="hidden",this.panelEl.style.width="0",this.panelEl.style.flexBasis="0",this.resizerEl.hidden=!0,this.resizerEl.setAttribute("aria-hidden","true"),this.resizerEl.style.display="none",this.resizerEl.style.visibility="hidden"}}toggleVisible(){this.setVisible(!this.outlineVisible)}setActiveLine(e){!Number.isFinite(e)||e<1||(this.activeLine=Math.floor(e),this.syncActiveState())}getWidth(){return this.width}isOutlineVisible(){return this.outlineVisible}expandAll(){this.collapsedNodeIds.size!==0&&(this.collapsedNodeIds.clear(),this.render())}collapseAll(){let e=new Set,n=i=>{for(let r of i)r.children.length>0&&(e.add(r.id),n(r.children))};n(this.nodes),this.collapsedNodeIds.clear();for(let i of e)this.collapsedNodeIds.add(i);this.render()}};var k=4,Li=/^([-*+]|\d{1,9}[.)])([ \t]+|$)/;function Ti(t,e,n){let i=0,r=0;for(;i<e&&r<t.length;)i=t[r]==="	"?An(i):i+1,r++;return" ".repeat(n+i-e)+t.slice(r)}function Mi(t){for(let e=t;e;e=e.parent)if(e.name==="ListItem")return e;return null}function An(t){return(Math.floor(t/k)+1)*k}function Hn(t,e,n,i){let r=[];for(let s=e.topNode.firstChild;s;s=s.nextSibling){if(s.name!=="BulletList"&&s.name!=="OrderedList")continue;let l=t.lineAt(s.from).number,d=t.lineAt(Math.max(s.from,s.to-1)).number;if(!i(l,d))continue;let a=new Map,c=[];for(let p=l;p<=d;p++){let u=t.line(p),m=/^[ \t]*/.exec(u.text)?.[0]??"";if(m.length===u.length)continue;let g=u.from+m.length,v=e.resolve(g,1),y=Mi(v);if(!y)continue;let S=me(v),C=oe(m,k),x=Li.exec(u.text.slice(m.length)),w=a.get(y.from),te=v.name==="ListMark"&&v.from===g,lt=!te&&S&&x?.[1]==="-"&&w&&C>w.sourceColumn;if(x&&!n[p]&&(te||lt)){te&&(c.length=0);let j=y.parent?.parent,N=j?.name==="ListItem"?a.get(j.from):void 0;if(lt){for(;c.length&&c[c.length-1].sourceColumn>=C;)c.pop();N=c[c.length-1]??w}let ne=x[1]==="-",P=C;ne?P=N?Math.max(An(N.targetColumn),Math.ceil(N.targetContent/k)*k):0:N&&(P+=N.targetContent-N.sourceContent);let dt={from:y.from,sourceColumn:C,targetColumn:P,sourceContent:oe(m+x[0],k),targetContent:oe(" ".repeat(P)+x[0],k),dash:ne};te?a.set(y.from,dt):c.push(dt);let ct=ne?"	".repeat(P/k):" ".repeat(P);(ne||P!==C)&&ct!==m&&r.push({from:u.from,to:g,insert:ct});continue}let He=c[c.length-1];if(He?.from===y.from&&C>=He.sourceContent&&(w=He),w?.dash&&S&&!n[p]&&!x){let j="	".repeat(w.targetColumn/k)+" ".repeat(w.targetContent-w.targetColumn);j!==m&&r.push({from:u.from,to:g,insert:j});continue}if(!w||C<w.sourceContent||w.targetContent===w.sourceContent)continue;let xi=Ti(m,w.sourceContent,w.targetContent);r.push({from:u.from,to:g,insert:xi})}}return r}var In=/^[ \t]*$/,ki=/^(FencedCode|CodeBlock|HTMLBlock|CommentBlock|ProcessingInstructionBlock|Table|LinkReference)$/,Ai=/^(ATXHeading[1-6]|BulletList|OrderedList)$/;function Hi(t,e,n=!1){let{doc:i}=t,r=W.parser.parse(new ce(i)),s=e?.map(({from:u,to:m})=>({first:i.lineAt(u).number,last:i.lineAt(Math.max(u,m-1)).number})),l=(u,m)=>!s||s.some(g=>g.first<=m&&u<=g.last),d=new Uint8Array(i.lines+1),a=(u,m)=>d.fill(1,u,m+1);if(r.iterate({enter:u=>{if(ki.test(u.name))return a(i.lineAt(u.from).number,i.lineAt(Math.max(u.from,u.to-1)).number),!1}}),i.line(1).text.trim()==="---")for(let u=2;u<=i.lines;u++){let m=i.line(u).text.trim();if(!(m!=="---"&&m!=="...")){a(1,u);break}}let c=i.toString();if(c.includes("<<<"))for(let u of qt(c))a(u.fromLine+1,u.toLine+1);if(c.includes("$$"))for(let[u,m]of kt(t,r))a(u,m);let p=Hn(i,r,d,l);if(n)return p;for(let u=1;u<=i.lines;){if(d[u]||!In.test(i.line(u).text)){u++;continue}let m=u;for(;u<=i.lines&&!d[u]&&In.test(i.line(u).text);)u++;m>1&&u<=i.lines&&u-m>1&&l(m-1,u)&&p.push({from:i.line(m).from,to:i.line(u).from,insert:`
`})}for(let u=r.topNode.firstChild;u;u=u.nextSibling){let m=u.prevSibling;if(!m||!Ai.test(u.name)||!u.name.startsWith("ATXHeading")&&m.name!=="Paragraph")continue;let g=i.lineAt(u.from),v=i.lineAt(Math.max(m.from,m.to-1));g.number===v.number+1&&l(v.number,g.number)&&!d[g.number]&&!d[v.number]&&p.push({from:g.from,to:g.from,insert:`
`})}return p.sort((u,m)=>u.from-m.from||u.to-m.to)}function Q(t,e,n=!1){if(!t.state.facet(E.editable)||t.state.readOnly||t.composing)return null;let i=Hi(t.state,e,n);if(i.length===0)return null;let r=t.state.changes(i);return t.dispatch({changes:r,annotations:[ie.userEvent.of("input.format"),Ft.of("full")]}),r}var ve=V.fromClass(class{pending=[];timer;update(t){t.docChanged&&(t.transactions.some(n=>n.docChanged&&!n.isUserEvent("input.format")&&["input","delete","move.line","indent"].some(i=>n.isUserEvent(i)))?(this.pending=this.pending.map(({from:n,to:i})=>({from:t.changes.mapPos(n,-1),to:t.changes.mapPos(i,1)})),t.changes.iterChangedRanges((n,i,r,s)=>{let l=t.state.doc.lineAt(r),d=t.state.doc.lineAt(Math.max(r,s-1)),a=z(t.state),c=!1;for(let p=l.number;p<=d.number;p++){let u=t.state.doc.line(p),m=u.text.trimStart();if(/^-(?:[ \t]|$)/.test(m)){c=!0;break}if(!m)continue;let g=u.to-m.length,y=me(a.resolve(g,1))?.getChild("ListMark");if(y&&t.state.sliceDoc(y.from,y.to)==="-"){c=!0;break}}c&&(this.pending.some(p=>p.from<=r&&p.to>=s)||this.pending.push({from:r,to:s}))})):this.pending=[]),(t.docChanged||t.selectionSet||t.focusChanged)&&this.schedule(t.view)}schedule(t){this.pending.length===0||this.timer!==void 0||(this.timer=window.setTimeout(()=>{if(this.timer=void 0,t.composing||this.pending.length===0)return;let{doc:e,selection:n}=t.state,i=t.hasFocus?n.ranges.map(a=>({from:e.lineAt(a.from).from,to:e.lineAt(a.to).to})):[],r=({from:a,to:c})=>i.some(p=>{let u=Math.max(a,c-1);return p.from<=u&&a<=p.to}),s=this.pending.filter(a=>!r(a));if(s.length===0)return;let l=this.pending.filter(r),d=Q(t,s,!0);this.pending=d?l.map(({from:a,to:c})=>({from:d.mapPos(a,-1),to:d.mapPos(c,1)})):l},0))}destroy(){this.timer!==void 0&&window.clearTimeout(this.timer)}},{eventObservers:{compositionend(t,e){this.schedule(e)}}});function Ii(t){let e=Number(t.name.slice(10)),n=t.parent;if(!n)return t.to;let i=t.nextSibling;for(;i;){let r=i.name??"",s=0;if(r.startsWith("ATXHeading")?s=Number(r.slice(10)):r==="SetextHeading1"?s=1:r==="SetextHeading2"&&(s=2),s!==0&&s<=e)return i.from;i=i.nextSibling}return n.to}function Ni(t,e){let n=t.state.doc.lineAt(e),i=z(t.state),r={node:null,from:-1};i.iterate({from:n.from,to:n.to+1,enter(l){(l.name==="ListMark"||l.name==="HeaderMark")&&l.from>r.from&&(r.from=l.from,r.node=l.node)}});let s=r.node?.parent??null;return s?s.name==="ListItem"?!!(s.getChild("BulletList")||s.getChild("OrderedList")):s.name.startsWith("ATXHeading")?n.to<Ii(s):!1:!1}function Pi(t){let e=t.querySelector(".cm-md-gutter-fold");return e||(e=document.createElement("span"),e.className="cm-md-gutter-fold",e.innerHTML='<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><polyline points="3,4.5 6,7.5 9,4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',t.appendChild(e),e)}function Nn(t){let e=t.dom.querySelector(".cm-lineNumbers");if(!e)return;let i=Array.from(e.querySelectorAll(".cm-gutterElement")).filter(s=>s.style.visibility!=="hidden"),r=t.viewportLineBlocks.filter(s=>s.type===0);i.forEach((s,l)=>{let d=r[l];if(!d)return;s.dataset.foldPos=String(d.from);let a=Ni(t,d.from),c=Pe(t.state).has(d.from);a?(s.classList.add("cm-md-foldable-line"),s.classList.toggle("is-folded",c),Pi(s)):(s.classList.remove("cm-md-foldable-line","is-folded"),s.querySelector(".cm-md-gutter-fold")?.remove())})}function Pn(t){let e=t.target?.closest(".cm-md-gutter-fold");return e?e.closest(".cm-gutterElement"):null}function Oi(t,e){Pn(e)&&(e.preventDefault(),e.stopPropagation())}function Ri(t,e){let n=Pn(e);if(!n)return;let i=Number(n.dataset.foldPos);if(!Number.isInteger(i))return;e.preventDefault(),e.stopPropagation();let r=Pe(t.state);r.has(i)?r.delete(i):r.add(i),t.dispatch({effects:yt.of(null)})}var be=V.fromClass(class{constructor(t){this.view=t;this.attachGutter(),Nn(t)}gutterEl=null;onMouseDown=t=>Oi(this.view,t);onClick=t=>Ri(this.view,t);attachGutter(){let t=this.view.dom.querySelector(".cm-lineNumbers");t!==this.gutterEl&&(this.gutterEl?.removeEventListener("mousedown",this.onMouseDown),this.gutterEl?.removeEventListener("click",this.onClick),this.gutterEl=t,t?.addEventListener("mousedown",this.onMouseDown),t?.addEventListener("click",this.onClick))}update(t){this.attachGutter(),Nn(t.view)}destroy(){this.gutterEl?.removeEventListener("mousedown",this.onMouseDown),this.gutterEl?.removeEventListener("click",this.onClick),this.gutterEl=null}});var On=V.fromClass(class{constructor(t){this.view=t;requestAnimationFrame(()=>this.updateCount())}countEl=null;update(t){this.updateCount()}updateCount(){if(!Yt(this.view.state)){this.countEl&&(this.countEl.remove(),this.countEl=null);return}let t=Qt(this.view.state),e=new Kt(t);if(!e.valid){this.countEl&&(this.countEl.textContent="",this.countEl.style.display="none");return}if(!this.countEl||!this.countEl.parentElement){this.countEl=document.createElement("span"),this.countEl.className="cm-search-match-count";let a=this.view.dom.querySelector(".cm-search")?.querySelector('input[name="search"]');if(a)a.after(this.countEl);else return}this.countEl.style.display="";let n=e.getCursor(this.view.state),i=0,r=0,s=this.view.state.selection.main,l=n.next();for(;!l.done;)i++,l.value.from===s.from&&l.value.to===s.to&&(r=i),l=n.next();i===0?(this.countEl.textContent="\u65E0\u7ED3\u679C",this.countEl.classList.add("cm-search-match-count-none")):(this.countEl.classList.remove("cm-search-match-count-none"),r>0?this.countEl.textContent=`${r}/${i}`:this.countEl.textContent=`${i} \u4E2A\u7ED3\u679C`)}destroy(){this.countEl&&(this.countEl.remove(),this.countEl=null)}});function b(t){return gt.of({name:t.name,alias:t.alias,extensions:t.extensions,load:t.load})}var D=[b({name:"JavaScript",alias:["js","jsx","ecmascript","node"],extensions:["js","mjs","cjs","jsx"],load:async()=>(await import("./chunks/dist-MTU7BWTI.js")).javascript({jsx:!0})}),b({name:"TypeScript",alias:["ts","tsx","typescriptreact"],extensions:["ts","tsx","mts","cts"],load:async()=>(await import("./chunks/dist-MTU7BWTI.js")).javascript({typescript:!0,jsx:!0})}),b({name:"Python",alias:["py","py3"],extensions:["py","pyw"],load:async()=>(await import("./chunks/dist-PFJGMBMT.js")).python()}),b({name:"HTML",alias:["htm","xhtml"],extensions:["html","htm"],load:async()=>(await import("./chunks/dist-6AIMX7BV.js")).html()}),b({name:"CSS",extensions:["css"],load:async()=>(await import("./chunks/dist-QUSRGHFN.js")).css()}),b({name:"JSON",alias:["jsonc","json5"],extensions:["json"],load:async()=>(await import("./chunks/dist-JUMUZ4QJ.js")).json()}),b({name:"Java",extensions:["java"],load:async()=>(await import("./chunks/dist-7XWCUYOO.js")).java()}),b({name:"C++",alias:["cpp","c","cc","cxx","h","hpp"],extensions:["cpp","c","cc","h","hpp"],load:async()=>(await import("./chunks/dist-TAOJOHMX.js")).cpp()}),b({name:"Rust",alias:["rs"],extensions:["rs"],load:async()=>(await import("./chunks/dist-N4U7LSTA.js")).rust()}),b({name:"Go",alias:["golang"],extensions:["go"],load:async()=>(await import("./chunks/dist-LBKF53US.js")).go()}),b({name:"SQL",extensions:["sql"],load:async()=>(await import("./chunks/dist-GKHBELJO.js")).sql()}),b({name:"PHP",extensions:["php"],load:async()=>(await import("./chunks/dist-6V6YWPUN.js")).php()}),b({name:"XML",alias:["svg","xsl","xsd"],extensions:["xml","svg","xsl"],load:async()=>(await import("./chunks/dist-Z72YRKXI.js")).xml()}),b({name:"YAML",alias:["yml"],extensions:["yaml","yml"],load:async()=>(await import("./chunks/dist-7X46RNVX.js")).yaml()}),b({name:"Shell",alias:["bash","sh","zsh","ksh","shell"],extensions:["sh","bash","zsh"],load:async()=>new O(R.define((await import("./chunks/shell-XBPQQBX7.js")).shell))}),b({name:"PowerShell",alias:["ps1","psm1","pwsh"],extensions:["ps1","psm1"],load:async()=>new O(R.define((await import("./chunks/powershell-HT5V4QAT.js")).powerShell))}),b({name:"Ruby",alias:["rb"],extensions:["rb"],load:async()=>new O(R.define((await import("./chunks/ruby-FCDXB6FO.js")).ruby))}),b({name:"Dockerfile",alias:["docker"],extensions:["dockerfile"],load:async()=>new O(R.define((await import("./chunks/dockerfile-SOBMIQG4.js")).dockerFile))}),b({name:"TOML",extensions:["toml"],load:async()=>new O(R.define((await import("./chunks/toml-POJI6VFR.js")).toml))}),b({name:"Diff",alias:["patch"],extensions:["diff","patch"],load:async()=>new O(R.define((await import("./chunks/diff-ECKLWAZL.js")).diff))})];function We(){return o.currentEditorMode==="live"||o.currentEditorMode==="viewer"||o.currentEditorMode==="source"}function Di(){return o.documentRelativePath.replace(/\\/g,"/").trim()}function Y(t){let e=Di();if(!e||!t)return t;let n=t.replace(/\r\n/g,`
`);return n===e||n.startsWith(`${e}
`)?t:`${e}
${t}`}function Rn(){document.addEventListener("copy",t=>{if(!We())return;let e=document.getElementById("editor"),n=window.getSelection();if(!e||!n||n.rangeCount===0||n.isCollapsed)return;let i=n.anchorNode;if(!i||!e.contains(i)||(i.nodeType===Node.ELEMENT_NODE?i:i.parentElement)?.closest("input, textarea, .cm-search, .cm-tooltip"))return;let s=n.toString(),l=t.clipboardData;!s||!l||(l.setData("text/plain",Y(s)),t.preventDefault())},!0)}function _e(){let t=document.body;return t.classList.contains("vscode-light")||t.classList.contains("vscode-high-contrast-light")?"light":"dark"}function qe(t){let e=window.__vscodeApi;e&&e.postMessage({type:"copyToClipboard",text:t})}function Dn(t,e=""){t.view&&t.destroy();let n=[t.editableCompartment.of(E.editable.of(!0)),t.lineWrappingCompartment.of(E.lineWrapping),t.activeLineCompartment.of(f.getBoolean("highlightActiveLine")?ae():[]),t.whitespaceCompartment.of([se(),f.getBoolean("highlightWhitespace")?de():[]]),t.lineNumbersCompartment.of([le(),be]),re.allowMultipleSelections.of(!0),mt(),Jt,ht({eventFilter:r=>r.altKey&&r.shiftKey}),ft({key:"Alt"}),E.domEventHandlers({wheel:(r,s)=>r.ctrlKey||r.metaKey?(r.preventDefault(),r.stopPropagation(),t.adjustFontScale(r.deltaY),!0):r.altKey?(r.preventDefault(),s.scrollDOM.scrollTop+=r.deltaY*5,!0):!1,scroll:(r,s)=>(t.scheduleViewportLineReport(s),!1),mousedown(r,s){if(!s.state.facet(E.editable)){let l=r.target;if(l instanceof Element&&l.closest('.cm-search, input, textarea, select, button, [contenteditable="true"]'))return!1;s.dom.hasAttribute("tabindex")||s.dom.setAttribute("tabindex","0"),s.dom.focus({preventScroll:!0})}return!1},keydown(r,s){if((r.ctrlKey||r.metaKey)&&r.key==="c"&&!r.shiftKey&&!s.state.facet(E.editable)){let{from:l,to:d}=s.state.selection.main;if(l!==d){let a=s.state.sliceDoc(l,d);return r.preventDefault(),qe(Y(a)),!0}}return!1}}),Vt(),jt({top:!0}),On,nn,re.phrases.of(en),Zt,pt.of([_t,...Ut,...tn,...Xt,...Wt,...zt]),At({base:W,codeLanguages:D,addKeymap:!0}),t.themeCompartment.of(Fe(_e())),t.livePreviewCompartment.of([K(),ve]),E.updateListener.of(r=>{if(r.docChanged&&(`${t.suppressOnChange}${r.view.composing}`,t.onChangeCallback),r.docChanged&&!t.suppressOnChange&&!r.view.composing&&t.onChangeCallback&&(`${r.state.doc.length}`,t.onChangeCallback(r.state.doc.toString())),(r.docChanged||r.selectionSet)&&t.onSelectionChangeCallback){let s=r.state.doc.lineAt(r.state.selection.main.head).number;t.onSelectionChangeCallback(s)}(r.docChanged||r.viewportChanged)&&t.scheduleViewportLineReport(r.view)}),E.domEventHandlers({compositionend:(r,s)=>(setTimeout(()=>{!t.suppressOnChange&&t.onChangeCallback&&!s.composing&&t.onChangeCallback(s.state.doc.toString())},20),!1),paste:(r,s)=>t.pasteHandler?t.pasteHandler(r,s):!1})],i=re.create({doc:e,extensions:n});return t.view=new E({state:i,parent:t.container}),t.applyFontScale(),t.reportViewportLine(t.view),Bi(t),$i(t),Promise.resolve()}function Bi(t){window.__lwmDebug={buildStamp:"2026-10-26T2100+quote-fix",view:t.view,syntaxTree:()=>z(t.view.state),getSourceRange:()=>Tt(t.view.state)}}function $i(t){let e=_e();t.themeObserver=new MutationObserver(()=>{let n=_e();n===e||!t.view||(e=n,t.view.dispatch({effects:t.themeCompartment.reconfigure(Fe(n))}))}),t.themeObserver.observe(document.body,{attributes:!0,attributeFilter:["class"]})}var Bn=`
#livewritemd-settings-root {
    position: fixed;
    inset: 0;
    z-index: 99999;
    display: none;
}
#livewritemd-settings-root[data-open="true"] { display: block; }

.fms-overlay {
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.42);
    animation: fms-fade 0.16s ease;
}
@keyframes fms-fade { from { opacity: 0; } }

.fms-window {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(920px, 94vw);
    height: min(720px, 90vh);
    display: flex;
    flex-direction: column;
    background: var(--vscode-editorBackground, #252526);
    color: var(--vscode-editorForeground, #d4d4d4);
    border: 1px solid var(--vscode-editorWidget-border, rgba(128,128,128,0.25));
    border-radius: 10px;
    box-shadow: 0 24px 70px rgba(0, 0, 0, 0.5);
    overflow: hidden;
    animation: fms-pop 0.18s ease;
}
@keyframes fms-pop {
    from { opacity: 0; transform: translate(-50%, -48%); }
}

.fms-header {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 14px 18px;
    border-bottom: 1px solid var(--vscode-editorGroup-border, rgba(128,128,128,0.18));
    font-size: 15px;
    font-weight: 600;
}
.fms-header-title { flex: 1 1 auto; }
.fms-header-sub {
    font-size: 11px;
    font-weight: 400;
    color: var(--vscode-descriptionForeground, #999);
    margin-right: 4px;
}
.fms-help {
    width: 26px; height: 26px;
    display: inline-flex; align-items: center; justify-content: center;
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.3));
    border-radius: 50%;
    background: transparent;
    color: inherit;
    font-size: 12px;
    cursor: pointer;
}
.fms-help:hover { background: var(--vscode-toolbar-hoverBackground, rgba(128,128,128,0.2)); }
.fms-close {
    width: 28px; height: 28px;
    display: inline-flex; align-items: center; justify-content: center;
    border: none; border-radius: 6px;
    background: transparent;
    color: inherit;
    font-size: 18px;
    cursor: pointer;
}
.fms-close:hover { background: var(--vscode-toolbar-hoverBackground, rgba(128,128,128,0.2)); }

.fms-body { flex: 1 1 auto; display: flex; min-height: 0; }

/* \u5E95\u90E8\u64CD\u4F5C\u680F\uFF1A\u5E94\u7528\u6309\u94AE\u56FA\u5B9A\u5728\u5DE6\u4E0B\u89D2 */
.fms-footer {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 16px;
    border-top: 1px solid var(--vscode-editorGroup-border, rgba(128,128,128,0.18));
}
/* \u5E38\u9A7B\u8BF4\u660E\uFF1A\u544A\u8BC9\u65B0\u624B\u4E0D\u7528\u627E\u300C\u4FDD\u5B58\u300D\u6309\u94AE */
.fms-footer-note {
    flex: 1 1 auto;
    font-size: 11px;
    color: var(--vscode-descriptionForeground, #888);
}
.fms-reset-all {
    padding: 4px 12px;
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.3));
    border-radius: 4px;
    background: transparent;
    color: var(--vscode-descriptionForeground, #bbb);
    font-size: 11.5px;
    cursor: pointer;
}
.fms-reset-all:hover { background: var(--vscode-toolbar-hoverBackground, rgba(128,128,128,0.2)); }
/* \u4E8C\u6B21\u786E\u8BA4\u6001\uFF1A\u53D8\u7EA2\u63D0\u9192\u300C\u8FD9\u4E00\u4E0B\u771F\u7684\u4F1A\u91CD\u7F6E\u5168\u90E8\u300D */
.fms-reset-all[data-armed="true"] {
    color: var(--vscode-errorForeground, #f48771);
    border-color: var(--vscode-errorForeground, #f48771);
    background: rgba(244, 135, 113, 0.12);
}
.fms-apply {
    padding: 5px 20px;
    border: none;
    border-radius: 4px;
    background: var(--vscode-button-background, #0e639c);
    color: var(--vscode-button-foreground, #ffffff);
    font-size: 12px;
    cursor: pointer;
}
.fms-apply:hover { background: var(--vscode-button-hoverBackground, #1177bb); }
.fms-apply:active { transform: translateY(1px); }
.fms-apply-hint {
    font-size: 11px;
    color: var(--vscode-descriptionForeground, #999);
    opacity: 0;
    transition: opacity 0.15s ease;
}
.fms-apply-hint[data-show="true"] { opacity: 1; }

/* \u5DE6\u680F\uFF1A\u641C\u7D22\u6846\u56FA\u5B9A\u5728\u9876\u90E8\uFF0C\u5206\u7EC4\u5217\u8868\u81EA\u5DF1\u6EDA\u52A8 */
.fms-nav {
    flex: 0 0 186px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    padding: 10px 8px;
    border-right: 1px solid var(--vscode-editorGroup-border, rgba(128,128,128,0.14));
}
.fms-nav-list {
    flex: 1 1 auto;
    overflow-y: auto;
}
.fms-search {
    flex: 0 0 auto;
    width: 100%;
    box-sizing: border-box;
    padding: 5px 8px;
    font-size: 12px;
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.3));
    border-radius: 4px;
    background: var(--vscode-input-background, #3c3c3c);
    color: var(--vscode-input-foreground, inherit);
    outline: none;
}
.fms-search:focus { border-color: var(--vscode-focusBorder, #007acc); }
.fms-search::placeholder { color: var(--vscode-input-placeholderForeground, #888); }
.fms-nav-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 7px 10px;
    margin-bottom: 2px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: inherit;
    text-align: left;
    font-size: 13px;
    cursor: pointer;
}
.fms-nav-btn:hover { background: var(--vscode-list-hoverBackground, rgba(128,128,128,0.15)); }
.fms-nav-btn[data-active="true"] {
    background: var(--vscode-list-activeSelectionBackground, rgba(79,193,255,0.25));
    color: var(--vscode-list-activeSelectionForeground, inherit);
}
.fms-nav-icon { width: 18px; text-align: center; }

/* \u4E8C\u7EA7\u5BFC\u822A\uFF1A\u7236\u5206\u7EC4\u53EF\u5C55\u5F00 / \u6536\u8D77\uFF0C\u5B50\u5206\u7EC4\u7F29\u8FDB\u663E\u793A */
.fms-nav-btn--parent { font-weight: 500; }
/* \u5F53\u524D\u9009\u4E2D\u9879\u5728\u5B83\u4E0B\u9762\u65F6\u7ED9\u4E00\u70B9\u5F31\u9AD8\u4EAE\uFF0C\u5E2E\u52A9\u4E00\u773C\u770B\u51FA\u5C42\u7EA7\u5F52\u5C5E */
.fms-nav-btn--parent[data-child-active="true"] {
    color: var(--vscode-list-activeSelectionForeground, inherit);
}
/* \u5C55\u5F00\u7BAD\u5934\uFF1A\u7528\u4F4D\u79FB\u8868\u793A\u72B6\u6001\uFF0C\u4E0D\u4F9D\u8D56\u989D\u5916\u7684\u5B57\u4F53\u56FE\u6807 */
.fms-nav-caret {
    margin-left: auto;
    font-size: 10px;
    opacity: 0.65;
    transition: transform 0.15s ease;
}
.fms-nav-btn--parent[data-expanded="false"] .fms-nav-caret {
    transform: rotate(-90deg);
}
/* \u5B50\u9879\u5217\u8868\uFF1A\u5DE6\u4FA7\u4E00\u6761\u7EC6\u5F15\u5BFC\u7EBF + \u7F29\u8FDB\uFF0C\u6CBF\u7528\u73B0\u6709\u914D\u8272\u53D8\u91CF */
.fms-nav-children {
    margin: 0 0 2px;
    padding-left: 6px;
    border-left: 1px solid var(--vscode-editorGroup-border, rgba(128,128,128,0.2));
    margin-left: 17px;
}
.fms-nav-children[data-expanded="false"] { display: none; }
.fms-nav-btn--child {
    padding: 6px 8px 6px 10px;
    font-size: 12.5px;
}
.fms-nav-btn--child .fms-nav-icon {
    width: 16px;
    font-size: 12px;
}

.fms-content {
    flex: 1 1 auto;
    overflow-y: auto;
    padding: 8px 22px 28px;
}

.fms-row {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 13px 2px;
    border-bottom: 1px solid var(--vscode-editorGroup-border, rgba(128,128,128,0.1));
}
.fms-info { flex: 1 1 auto; min-width: 0; }
.fms-label { font-size: 13px; font-weight: 500; }
.fms-desc { margin-top: 3px; font-size: 11.5px; color: var(--vscode-descriptionForeground, #999); line-height: 1.5; }
.fms-control { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; }

/* toggle switch */
.fms-switch {
    position: relative;
    width: 38px; height: 20px;
    border-radius: 999px;
    background: rgba(128,128,128,0.35);
    border: none;
    cursor: pointer;
    transition: background 0.15s ease;
}
.fms-switch::after {
    content: "";
    position: absolute;
    top: 2px; left: 2px;
    width: 16px; height: 16px;
    border-radius: 50%;
    background: #fff;
    transition: transform 0.15s ease;
}
.fms-switch[data-on="true"] { background: var(--vscode-button-background, #0e639c); }
.fms-switch[data-on="true"]::after { transform: translateX(18px); }

/* slider */
.fms-slider { width: 150px; accent-color: var(--vscode-focusBorder, #007acc); }
.fms-slider-value {
    min-width: 52px;
    text-align: right;
    font-size: 12px;
    color: var(--vscode-descriptionForeground, #aaa);
}

/* color */
.fms-color {
    width: 32px; height: 24px;
    padding: 0;
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.3));
    border-radius: 5px;
    background: none;
    cursor: pointer;
}
.fms-color::-webkit-color-swatch-wrapper { padding: 2px; }
.fms-color::-webkit-color-swatch { border: none; border-radius: 3px; }
.fms-color-text {
    width: 78px;
    font-size: 11px;
    padding: 3px 6px;
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.3));
    border-radius: 4px;
    background: var(--vscode-input-background, #3c3c3c);
    color: inherit;
}
.fms-reset {
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.3));
    border-radius: 4px;
    background: transparent;
    color: var(--vscode-descriptionForeground, #bbb);
    font-size: 11px;
    padding: 3px 8px;
    cursor: pointer;
}
.fms-reset:hover { background: var(--vscode-toolbar-hoverBackground, rgba(128,128,128,0.2)); }
.fms-auto-tag {
    font-size: 10.5px;
    color: var(--vscode-descriptionForeground, #999);
}

/* \u5B57\u4F53\u9009\u62E9\uFF1A\u8F93\u5165\u6846 + datalist + \u300C\u8DDF\u968F\u300D\u6309\u94AE */
.fms-font {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
}
.fms-font .fms-text {
    flex: 1;
    min-width: 190px;
}

/* select / text */
.fms-select, .fms-text {
    min-width: 200px;
    font-size: 12px;
    padding: 5px 8px;
    border: 1px solid var(--vscode-dropdown-border, rgba(128,128,128,0.3));
    border-radius: 4px;
    background: var(--vscode-dropdown-background, #3c3c3c);
    color: var(--vscode-dropdown-foreground, inherit);
}
.fms-text {
    background: var(--vscode-input-background, #3c3c3c);
    border-color: var(--vscode-input-border, rgba(128,128,128,0.3));
}
/* \u5206\u7EC4\u6807\u9898 + \u4E00\u53E5\u8BDD\u8BF4\u660E */
.fms-section-head { margin: 14px 2px 2px; }
.fms-section-head:first-child { margin-top: 4px; }
.fms-section-title {
    font-size: 15px;
    font-weight: 600;
    color: var(--vscode-editorForeground, inherit);
}
.fms-section-desc {
    margin-top: 4px;
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--vscode-descriptionForeground, #999);
}

/* \u65B0\u624B\u5F15\u5BFC\u5361\u7247 */
.fms-guide {
    margin: 6px 0 14px;
    padding: 12px 14px;
    border: 1px solid var(--vscode-focusBorder, rgba(0,122,204,0.55));
    border-radius: 8px;
    background: var(--vscode-editorWidget-background, rgba(79,193,255,0.07));
}
.fms-guide-head {
    display: flex;
    align-items: center;
    gap: 8px;
}
.fms-guide-title {
    flex: 1 1 auto;
    font-size: 13px;
    font-weight: 600;
}
.fms-guide-close {
    border: none;
    background: transparent;
    color: var(--vscode-descriptionForeground, #999);
    font-size: 16px;
    line-height: 1;
    cursor: pointer;
    padding: 0 2px;
}
.fms-guide-close:hover { color: var(--vscode-editorForeground, inherit); }
.fms-guide-steps {
    margin: 8px 0 0;
    padding-left: 18px;
    font-size: 12px;
    line-height: 1.65;
    color: var(--vscode-editorForeground, inherit);
}
.fms-guide-steps li { margin-bottom: 4px; }
.fms-guide-tip {
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px dashed var(--vscode-editorGroup-border, rgba(128,128,128,0.2));
    font-size: 11.5px;
    line-height: 1.6;
    color: var(--vscode-descriptionForeground, #999);
}

/* \u5DF2\u6539\u52A8\u6807\u8BB0 / \u884C\u5C3E\u6062\u590D\u9ED8\u8BA4 / \u641C\u7D22\u91CC\u7684\u5206\u7EC4\u6807\u7B7E */
.fms-mod-badge {
    display: none;
    margin-left: 8px;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 400;
    color: var(--vscode-focusBorder, #4fc1ff);
    background: rgba(79, 193, 255, 0.15);
}
.fms-row[data-modified="true"] .fms-mod-badge { display: inline-block; }
.fms-row-reset {
    flex: 0 0 auto;
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.3));
    border-radius: 4px;
    background: transparent;
    color: var(--vscode-descriptionForeground, #bbb);
    font-size: 10.5px;
    padding: 3px 8px;
    cursor: pointer;
    white-space: nowrap;
}
.fms-row-reset:hover { background: var(--vscode-toolbar-hoverBackground, rgba(128,128,128,0.2)); }
.fms-row-chip {
    margin-right: 6px;
    padding: 1px 6px;
    border: 1px solid var(--vscode-editorGroup-border, rgba(128,128,128,0.3));
    border-radius: 4px;
    background: transparent;
    color: var(--vscode-descriptionForeground, #999);
    font-size: 10.5px;
    font-weight: 400;
    cursor: pointer;
}
.fms-row-chip:hover {
    color: var(--vscode-editorForeground, inherit);
    border-color: var(--vscode-focusBorder, #007acc);
}
/* \u4ECE\u641C\u7D22\u8DF3\u56DE\u5206\u7EC4\u65F6\uFF0C\u76EE\u6807\u884C\u95EA\u4E00\u4E0B\uFF0C\u5E2E\u52A9\u773C\u775B\u5B9A\u4F4D */
.fms-row[data-flash="true"] { animation: fms-flash 1.2s ease; }
@keyframes fms-flash {
    0% { background: rgba(79, 193, 255, 0.22); }
    100% { background: transparent; }
}

/* \u641C\u7D22\u65E0\u7ED3\u679C */
.fms-empty {
    padding: 28px 8px;
    font-size: 12.5px;
    line-height: 1.8;
    text-align: center;
    color: var(--vscode-descriptionForeground, #999);
}
`;function Ue(t){let e=t.trim();if(/^#[0-9a-fA-F]{6}$/.test(e))return e;if(/^#[0-9a-fA-F]{3}$/.test(e))return"#"+e.slice(1).split("").map(s=>s+s).join("");let n=document.createElement("span");n.style.color=e,document.body.appendChild(n);let i=getComputedStyle(n).color;n.remove();let r=i.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);return r?"#"+[r[1],r[2],r[3]].map(s=>Number(s).toString(16).padStart(2,"0")).join(""):"#888888"}var Fi={h1Color:".cm-md-heading-1",h2Color:".cm-md-heading-2",h3Color:".cm-md-heading-3",h4Color:".cm-md-heading-4",h5Color:".cm-md-heading-5",h6Color:".cm-md-heading-6",boldColor:".cm-md-bold",italicColor:".cm-md-italic",strikethroughColor:".cm-md-strikethrough",inlineCodeColor:".cm-md-code",inlineCodeBackground:".cm-md-code",codeblockBackground:".cm-md-codeblock",codeblockEdge:".cm-md-codeblock",linkColor:".cm-md-link",quoteBorderColor:".cm-md-blockquote",quoteTextColor:".cm-md-blockquote",hrColor:".cm-md-hr",tableBorderColor:".cm-md-tcell",tableHeaderBackground:".cm-md-table-header .cm-md-tcell",tableStripeBackground:".cm-md-tcell",tableSelectedBackground:".cm-md-tcell-selected",bulletColor:".cm-md-bullet, .cm-md-list-prefix",checkboxAccent:".cm-md-checkbox"},Vi=new Set(["inlineCodeBackground","codeblockBackground","tableHeaderBackground","tableStripeBackground"]);function $n(t){if(t==="bodyColorLight"||t==="bodyColorDark"){let l=t==="bodyColorLight",d=getComputedStyle(document.documentElement).getPropertyValue(l?"--livewritemd-body-color-light":"--livewritemd-body-color-dark").trim();return d?Ue(d):l?"#000000":"#eeeeee"}let e=Fi[t];if(!e)return null;let n=document.querySelector(e);if(!n)return null;let i=getComputedStyle(n),s=(Vi.has(t)?i.backgroundColor:i.color).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);return s?"#"+[s[1],s[2],s[3]].map(l=>Number(l).toString(16).padStart(2,"0")).join(""):null}function zi(t,e){let n=document.createElement("button");n.className="fms-switch",n.type="button";let i=()=>n.setAttribute("data-on",String(f.getBoolean(t.key)));return i(),n.addEventListener("click",()=>{e.commit(!f.getBoolean(t.key)),i()}),n}function Wi(t,e){let n=document.createElement("div");n.style.display="flex",n.style.alignItems="center",n.style.gap="8px";let i=document.createElement("input");i.type="range",i.className="fms-slider",i.min=String(t.min??0),i.max=String(t.max??100),i.step=String(t.step??1),i.value=String(f.getNumber(t.key));let r=document.createElement("span");r.className="fms-slider-value";let s=()=>{let d=f.getNumber(t.key),a=t.valueLabels?.find(p=>p.value===d);if(a)return a.label;let c=(String(t.step??1).split(".")[1]??"").length;return`${d.toFixed(c)}${t.unit??""}`},l=()=>{r.textContent=s()};return l(),i.addEventListener("input",()=>{e.commit(Number(i.value)),l()}),n.appendChild(i),n.appendChild(r),n}function _i(t,e){let n=document.createElement("div");n.style.display="flex",n.style.alignItems="center",n.style.gap="6px";let i=document.createElement("input");i.type="color",i.className="fms-color";let r=document.createElement("input");r.type="text",r.className="fms-color-text",r.spellcheck=!1;let s=document.createElement("span");s.className="fms-auto-tag";let l=document.createElement("button");l.type="button",l.className="fms-reset",l.textContent="\u91CD\u7F6E";let d=()=>f.getString(t.key),a=()=>d().trim()==="",c=()=>{if(a())i.value=$n(t.key)??"#888888",r.value="\u81EA\u52A8",s.textContent="\u8DDF\u968F\u4E3B\u9898",l.style.display="none";else{let p=Ue(d());i.value=p,r.value=d(),s.textContent="",l.style.display=""}};return i.addEventListener("input",()=>{e.commit(i.value),c()}),r.addEventListener("change",()=>{let p=r.value.trim();p===""||p==="\u81EA\u52A8"?e.commit(""):e.commit(p),c()}),l.addEventListener("click",()=>{e.commit(""),c()}),c(),n.appendChild(i),n.appendChild(r),n.appendChild(s),n.appendChild(l),n}var Ge=[];function Fn(t){Ge=t}var Ee=new Set,T=new Map;function ye(t,e){for(let n of e){let i=document.createElement("option");i.value=n,t.appendChild(i)}}function qi(t,e){if(t.innerHTML="",Ge.length>0){ye(t,Ge);return}let n=(e??[]).map(i=>i.value).filter(i=>i.length>0);ye(t,n)}function Ui(t,e){let n=document.createElement("div");n.className="fms-font";let i=document.createElement("input");i.type="text",i.className="fms-text",i.value=f.getString(t.key),i.placeholder=t.placeholder??"\u8F93\u5165\u5B57\u4F53\u540D\u7B5B\u9009\uFF0C\u6216\u5C55\u5F00\u5217\u8868\u9009\u62E9",i.spellcheck=!1;let r=`fms-font-list-${t.key}`;i.setAttribute("list",r);let s=document.createElement("datalist");s.id=r,qi(s,t.options),Ee.add(s),i.addEventListener("input",()=>{let d=i.value.trim();T.set(t.key,d),f.set(t.key,d)}),i.addEventListener("change",()=>{T.delete(t.key),e.commit(i.value.trim())});let l=document.createElement("button");return l.type="button",l.className="fms-reset",l.textContent="\u8DDF\u968F",l.title="\u6E05\u7A7A\uFF0C\u6539\u7528\u9ED8\u8BA4\u5B57\u4F53",l.addEventListener("click",()=>{i.value="",T.delete(t.key),e.commit("")}),n.appendChild(i),n.appendChild(s),n.appendChild(l),n}function Gi(t,e){let n=document.createElement("select");n.className="fms-select";for(let i of t.options??[]){let r=document.createElement("option");r.value=i.value,r.textContent=i.label,n.appendChild(r)}return n.value=f.getString(t.key)||String(t.default),n.addEventListener("change",()=>e.commit(n.value)),n}function ji(t,e){let n=document.createElement("input");return n.type="text",n.className="fms-text",n.value=f.getString(t.key),t.placeholder&&(n.placeholder=t.placeholder),n.addEventListener("input",()=>{T.set(t.key,n.value),f.set(t.key,n.value)}),n.addEventListener("change",()=>{T.delete(t.key),e.commit(n.value)}),n}function Vn(t,e){switch(t.control){case"toggle":return zi(t,e);case"slider":return Wi(t,e);case"color":return _i(t,e);case"select":return Gi(t,e);case"text":return ji(t,e);case"font":return Ui(t,e);default:return document.createElement("span")}}var zn="livewritemd.settingsGuideDismissed",Wn=new Set(["color","font"]),je=class{root;navEl;contentEl;searchEl;resetAllBtn;applyHint;activeSection=M[0].id;expandedParents=new Set;query="";onChange=null;applyHintTimer=null;resetAllArmed=!1;resetAllTimer=null;guideForced=!1;constructor(){let e=document.createElement("style");e.textContent=Bn,document.head.appendChild(e),this.root=document.createElement("div"),this.root.id="livewritemd-settings-root",this.root.innerHTML=`
            <div class="fms-overlay"></div>
            <div class="fms-window" role="dialog" aria-modal="true" aria-label="LiveWriteMD \u8BBE\u7F6E" tabindex="-1">
                <div class="fms-header">
                    <span class="fms-header-title">LiveWriteMD \u8BBE\u7F6E</span>
                    <span class="fms-header-sub">\u6539\u52A8\u5373\u65F6\u9884\u89C8\uFF0C\u81EA\u52A8\u4FDD\u5B58</span>
                    <button class="fms-help" type="button" title="\u4F7F\u7528\u8BF4\u660E">?</button>
                    <button class="fms-close" type="button" aria-label="\u5173\u95ED">\u2715</button>
                </div>
                <div class="fms-body">
                    <div class="fms-nav">
                        <input class="fms-search" type="search" spellcheck="false"
                            placeholder="\u641C\u7D22\u8BBE\u7F6E\u2026" aria-label="\u641C\u7D22\u8BBE\u7F6E" />
                        <div class="fms-nav-list"></div>
                    </div>
                    <div class="fms-content"></div>
                </div>
                <div class="fms-footer">
                    <button class="fms-apply" type="button">\u5E94\u7528</button>
                    <span class="fms-apply-hint"></span>
                    <span class="fms-footer-note">\u5F00\u5173 / \u6ED1\u6746 / \u989C\u8272\u5373\u65F6\u751F\u6548\uFF1B\u6587\u672C\u6846\u56DE\u8F66\u6216\u5931\u7126\u4FDD\u5B58</span>
                    <button class="fms-reset-all" type="button" title="\u628A\u6240\u6709\u8BBE\u7F6E\u6062\u590D\u4E3A\u9ED8\u8BA4\u503C">\u5168\u90E8\u6062\u590D\u9ED8\u8BA4</button>
                </div>
            </div>
        `,document.body.appendChild(this.root),this.navEl=this.root.querySelector(".fms-nav-list"),this.contentEl=this.root.querySelector(".fms-content"),this.searchEl=this.root.querySelector(".fms-search"),this.resetAllBtn=this.root.querySelector(".fms-reset-all"),this.applyHint=this.root.querySelector(".fms-apply-hint"),this.root.querySelector(".fms-apply").addEventListener("click",()=>{this.applyPending(),this.showHint("\u5DF2\u5E94\u7528")}),this.resetAllBtn.addEventListener("click",()=>this.handleResetAll()),this.root.querySelector(".fms-help").addEventListener("click",()=>{this.guideForced=!0,this.activeSection=M[0].id,this.clearSearch(),this.syncNavActive(),this.buildContent()}),this.searchEl.addEventListener("input",()=>{let i=this.searchEl.value.trim();i!==this.query&&(this.query=i,this.buildContent())}),this.searchEl.addEventListener("keydown",i=>{i.key!=="Escape"||!this.searchEl.value||(i.preventDefault(),i.stopPropagation(),this.clearSearch(),this.buildContent(),this.searchEl.focus())}),this.root.addEventListener("keydown",i=>{if(i.key!=="/"||i.ctrlKey||i.metaKey||i.altKey)return;let r=i.target?.tagName;r==="INPUT"||r==="TEXTAREA"||r==="SELECT"||(i.preventDefault(),this.searchEl.focus())}),this.root.querySelector(".fms-close").addEventListener("click",()=>this.close()),this.root.querySelector(".fms-overlay").addEventListener("click",()=>this.close()),this.root.addEventListener("keydown",i=>{i.key==="Escape"&&this.close()});for(let i of M)(i.children?.length??0)>0&&this.expandedParents.add(i.id);this.buildNav()}registerChangeHandler(e){this.onChange=e}buildNav(){for(let e of M){if((e.children?.length??0)===0){this.navEl.appendChild(this.buildNavButton(e,!1));continue}let n=document.createElement("div");n.className="fms-nav-group";let i=document.createElement("button");i.type="button",i.className="fms-nav-btn fms-nav-btn--parent",i.dataset.parentId=e.id,i.title=e.description??e.label,i.innerHTML=`
                <span class="fms-nav-icon">${e.icon}</span>
                <span class="fms-nav-label">${e.label}</span>
                <span class="fms-nav-caret" aria-hidden="true">\u25BE</span>
            `,i.addEventListener("click",()=>this.toggleParent(e));let r=document.createElement("div");r.className="fms-nav-children",r.dataset.childrenOf=e.id;for(let s of e.children??[])r.appendChild(this.buildNavButton(s,!0));n.appendChild(i),n.appendChild(r),this.navEl.appendChild(n)}this.syncNavActive()}buildNavButton(e,n){let i=document.createElement("button");return i.type="button",i.className=`fms-nav-btn${n?" fms-nav-btn--child":""}`,i.dataset.sectionId=e.id,i.innerHTML=`<span class="fms-nav-icon">${e.icon}</span><span class="fms-nav-label">${e.label}</span>`,i.title=e.description??e.label,i.addEventListener("click",()=>{this.activeSection=e.id,this.clearSearch(),this.expandAncestors(e.id),this.syncNavActive(),this.buildContent()}),i}leafIdsOf(e){let n=[];for(let i of e.children??[])(i.children?.length??0)>0?n.push(...this.leafIdsOf(i)):n.push(i.id);return n}expandAncestors(e){for(let n of M)(n.children?.length??0)!==0&&this.leafIdsOf(n).includes(e)&&this.expandedParents.add(n.id)}toggleParent(e){let n=this.query!=="",i=!this.expandedParents.has(e.id),r=!1;if(i){this.expandedParents.add(e.id);let s=this.leafIdsOf(e);!s.includes(this.activeSection)&&s.length>0&&(this.activeSection=s[0],r=!0)}else this.expandedParents.delete(e.id);n&&(this.clearSearch(),r=!0),r&&this.buildContent(),this.syncNavActive()}syncNavActive(){for(let e of this.navEl.querySelectorAll("[data-section-id]"))e.setAttribute("data-active",String(e.dataset.sectionId===this.activeSection));for(let e of this.navEl.querySelectorAll(".fms-nav-btn--parent")){let n=e.dataset.parentId??"",i=M.find(r=>r.id===n);e.setAttribute("data-expanded",String(this.expandedParents.has(n))),e.setAttribute("data-child-active",String(i?this.leafIdsOf(i).includes(this.activeSection):!1))}for(let e of this.navEl.querySelectorAll(".fms-nav-children")){let n=e.dataset.childrenOf??"";e.setAttribute("data-expanded",String(this.expandedParents.has(n)))}}parentLabelOf(e){for(let n of M)if((n.children?.length??0)!==0&&this.leafIdsOf(n).includes(e))return n.label}clearSearch(){this.query="",this.searchEl.value=""}buildContent(){if(this.contentEl.scrollTop=0,this.contentEl.innerHTML="",Ee.clear(),this.query){this.buildSearchResults();return}let e=ue.find(n=>n.id===this.activeSection)??ue[0];if(e.id===M[0].id){let n=this.buildGuide();n&&this.contentEl.appendChild(n)}this.contentEl.appendChild(this.buildSectionHead(e));for(let n of e.items??[])n.hidden||this.contentEl.appendChild(this.buildRow(n))}buildSectionHead(e){let n=document.createElement("div");n.className="fms-section-head";let i=document.createElement("div");if(i.className="fms-section-title",i.textContent=`${e.icon} ${e.label}`,n.appendChild(i),e.description){let r=document.createElement("div");r.className="fms-section-desc",r.textContent=e.description,n.appendChild(r)}return n}buildGuide(){if(!(this.guideForced||(()=>{try{return localStorage.getItem(zn)!=="1"}catch{return!0}})()))return null;let n=document.createElement("div");return n.className="fms-guide",n.innerHTML=`
            <div class="fms-guide-head">
                <span class="fms-guide-title">\u{1F44B} \u7B2C\u4E00\u6B21\u7528\uFF1F\u6309\u8FD9\u4E09\u6B65\u8C03</span>
                <button class="fms-guide-close" type="button" title="\u6536\u8D77\u5F15\u5BFC">\xD7</button>
            </div>
            <ol class="fms-guide-steps">
                <li><b>\u5DE6\u8FB9\u9009\u5206\u7EC4</b>\uFF1A\u6309\u7528\u9014\u5206\u597D\u4E86\uFF08\u7F16\u8F91\u5668 / \u6807\u9898\u4E0E\u6587\u5B57 / \u8868\u683C / \u601D\u7EF4\u5BFC\u56FE\u2026\uFF09\uFF0C
                    \u6BCF\u4E2A\u5206\u7EC4\u6807\u9898\u4E0B\u90FD\u5199\u4E86\u5B83\u5F71\u54CD\u4EC0\u4E48\u3002</li>
                <li><b>\u53F3\u8FB9\u76F4\u63A5\u6539</b>\uFF1A\u5F00\u5173\u70B9\u4E00\u4E0B\uFF1B\u6ED1\u6746\u5DE6\u53F3\u62D6\uFF1B\u989C\u8272\u70B9\u8272\u5757\uFF0C
                    <b>\u7559\u7A7A\u6216\u70B9\u300C\u91CD\u7F6E\u300D\u4E00\u822C\u8868\u793A\u8DDF\u968F\u4E3B\u9898</b>\uFF08\u4E2A\u522B\u9879\u662F\u300C\u4E0D\u663E\u793A\u300D\uFF0C\u89C1\u8BE5\u9879\u8BF4\u660E\uFF09\uFF1B
                    \u5B57\u4F53\u6846\u8F93\u5165\u51E0\u4E2A\u5B57\u6BCD\u5C31\u4F1A\u7B5B\u9009\u3002</li>
                <li><b>\u4E0D\u7528\u624B\u52A8\u4FDD\u5B58</b>\uFF1A\u5F00\u5173 / \u6ED1\u6746 / \u989C\u8272\u7ACB\u523B\u751F\u6548\uFF1B\u6587\u672C\u6846\u548C\u5B57\u4F53\u6846\u6309\u56DE\u8F66\u6216\u70B9\u7A7A\u767D\u5904\u751F\u6548\u3002
                    \u6539\u52A8\u4F1A\u5199\u8FDB VS Code \u7528\u6237\u8BBE\u7F6E\uFF0C\u4E0B\u6B21\u6253\u5F00\u4ECD\u7136\u4FDD\u7559\u3002</li>
            </ol>
            <div class="fms-guide-tip">
                \u6539\u574F\u4E86\uFF1F\u628A\u9F20\u6807\u79FB\u5230\u8BBE\u7F6E\u9879\u4E0A\uFF0C\u884C\u5C3E\u4F1A\u51FA\u73B0\u300C\u6062\u590D\u9ED8\u8BA4\u300D\uFF1B\u4E5F\u53EF\u4EE5\u70B9\u5E95\u90E8\u300C\u5168\u90E8\u6062\u590D\u9ED8\u8BA4\u300D\u3002
                \u627E\u4E0D\u5230\u67D0\u9879\uFF1F\u5728\u5DE6\u4E0A\u89D2\u641C\u7D22\u6846\u8F93\u5165\u5173\u952E\u8BCD\uFF08\u8BD5\u8BD5\u300C\u5B57\u4F53\u300D\u300C\u884C\u8DDD\u300D\u300C\u8868\u683C\u300D\u300C\u5BFC\u56FE\u300D\uFF09\u3002
            </div>
        `,n.querySelector(".fms-guide-close").addEventListener("click",()=>{this.guideForced=!1;try{localStorage.setItem(zn,"1")}catch{}this.buildContent()}),n}buildSearchResults(){let e=this.query.toLowerCase(),n=[];for(let r of ue){let s=this.parentLabelOf(r.id);for(let l of r.items??[]){if(l.hidden)continue;[l.label,l.description,l.key,r.label,s].filter(Boolean).join(`
`).toLowerCase().includes(e)&&n.push({section:r,item:l})}}let i=document.createElement("div");if(i.className="fms-section-head",i.innerHTML=`
            <div class="fms-section-title">\u{1F50D} \u641C\u7D22\u7ED3\u679C</div>
            <div class="fms-section-desc">\u5339\u914D\u300C${Ki(this.query)}\u300D\u7684\u8BBE\u7F6E ${n.length} \u9879</div>
        `,this.contentEl.appendChild(i),n.length===0){let r=document.createElement("div");r.className="fms-empty",r.innerHTML="\u6CA1\u6709\u627E\u5230\u5339\u914D\u7684\u8BBE\u7F6E\u3002<br>\u8BD5\u8BD5\u66F4\u77ED\u7684\u5173\u952E\u8BCD\uFF0C\u4F8B\u5982\u300C\u5B57\u4F53\u300D\u300C\u884C\u8DDD\u300D\u300C\u989C\u8272\u300D\u300C\u5BFC\u56FE\u300D\u3002",this.contentEl.appendChild(r);return}for(let{section:r,item:s}of n)this.contentEl.appendChild(this.buildRow(s,r))}buildRow(e,n){let i=document.createElement("div");i.className="fms-row",i.dataset.key=e.key;let r=document.createElement("div");r.className="fms-info";let s=document.createElement("div");if(s.className="fms-label",n){let p=document.createElement("button");p.type="button",p.className="fms-row-chip",p.textContent=n.label,p.title=`\u524D\u5F80\u300C${n.label}\u300D\u5206\u7EC4`,p.addEventListener("click",()=>this.revealItem(n.id,e.key)),s.appendChild(p)}s.appendChild(document.createTextNode(e.label));let l=document.createElement("span");if(l.className="fms-mod-badge",l.textContent="\u5DF2\u6539\u52A8",s.appendChild(l),r.appendChild(s),e.description){let p=document.createElement("div");p.className="fms-desc",p.textContent=e.description,r.appendChild(p)}let d=Vn(e,{commit:p=>{this.commitItem(e.key,p),this.syncRowState(i,e)}}),a=document.createElement("div");a.className="fms-control",a.appendChild(d);let c=document.createElement("button");return c.type="button",c.className="fms-row-reset",c.textContent="\u6062\u590D\u9ED8\u8BA4",c.title=`\u6062\u590D\u4E3A\u9ED8\u8BA4\u503C\uFF1A${String(e.default)===""?"\u8DDF\u968F\u4E3B\u9898":String(e.default)}`,Wn.has(e.control)&&(c.style.display="none"),c.addEventListener("click",()=>this.resetItem(e)),i.appendChild(r),i.appendChild(a),i.appendChild(c),this.syncRowState(i,e),i}syncRowState(e,n){let i=!this.isDefault(n);if(e.setAttribute("data-modified",String(i)),!Wn.has(n.control)){let r=e.querySelector(".fms-row-reset");r&&(r.style.display=i?"":"none")}}isDefault(e){let n=f.get(e.key);return typeof e.default=="number"?Number(n)===e.default:String(n??"")===String(e.default)}commitItem(e,n){f.set(e,n),this.onChange?.(e,n)}resetItem(e){T.delete(e.key),this.commitItem(e.key,e.default);let n=this.contentEl.scrollTop;this.buildContent(),this.contentEl.scrollTop=n,this.showHint("\u5DF2\u6062\u590D\u9ED8\u8BA4")}handleResetAll(){if(!this.resetAllArmed){this.resetAllArmed=!0,this.resetAllBtn.textContent="\u518D\u70B9\u4E00\u6B21\u786E\u8BA4",this.resetAllBtn.setAttribute("data-armed","true"),this.resetAllTimer!==null&&window.clearTimeout(this.resetAllTimer),this.resetAllTimer=window.setTimeout(()=>this.disarmResetAll(),4e3);return}this.disarmResetAll(),T.clear();for(let e of Ie)this.commitItem(e.key,e.default);f.reapplyAll(),this.buildContent(),this.showHint("\u5DF2\u6062\u590D\u5168\u90E8\u9ED8\u8BA4\u503C")}disarmResetAll(){this.resetAllTimer!==null&&(window.clearTimeout(this.resetAllTimer),this.resetAllTimer=null),this.resetAllArmed=!1,this.resetAllBtn.textContent="\u5168\u90E8\u6062\u590D\u9ED8\u8BA4",this.resetAllBtn.removeAttribute("data-armed")}revealItem(e,n){this.activeSection=e,this.clearSearch(),this.expandAncestors(e),this.syncNavActive(),this.buildContent();let i=this.contentEl.querySelector(`.fms-row[data-key="${n}"]`);i&&(i.scrollIntoView({block:"center"}),i.setAttribute("data-flash","true"),window.setTimeout(()=>i.removeAttribute("data-flash"),1200))}showHint(e){this.applyHint.textContent=e,this.applyHint.setAttribute("data-show","true"),this.applyHintTimer!==null&&window.clearTimeout(this.applyHintTimer),this.applyHintTimer=window.setTimeout(()=>{this.applyHint.setAttribute("data-show","false")},1400)}open(e){e&&(this.onChange=e),this.clearSearch(),this.disarmResetAll(),this.syncNavActive(),this.buildContent(),this.root.setAttribute("data-open","true"),this.root.querySelector(".fms-window").focus()}setSystemFonts(e){let n=(Array.isArray(e)?e:[]).filter(i=>typeof i=="string").map(i=>i.trim()).filter(i=>i.length>0);if(n.length!==0){Fn(n);for(let i of Ee)i.innerHTML="",ye(i,n)}}applyPending(){for(let[e,n]of T)this.commitItem(e,n);T.clear(),f.reapplyAll();for(let e of this.contentEl.querySelectorAll(".fms-row")){let n=e.dataset.key,i=Ie.find(r=>r.key===n);i&&this.syncRowState(e,i)}}close(){T.size>0&&this.applyPending(),this.disarmResetAll(),this.root.setAttribute("data-open","false")}get isOpen(){return this.root.getAttribute("data-open")==="true"}};function Ki(t){return t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}var we=new je;var Qi={live:"\u5B9E\u65F6",source:"\u6E90\u7801",viewer:"\u9605\u8BFB",mindmap:"\u5BFC\u56FE",slides:"\u5E7B\u706F\u7247"};function _n(){let t=o.editor?.getView(),e=t?.state.doc,n=e?.lines??0,i=e?.length??0,r=Math.round(i/102.4)/10,s=o.currentEditorMode,l=`${Qi[s]??s} \xB7 \u884C ${n} \xB7 ${r}KB`,d={mode:s,lines:n,bytes:i};if(s==="mindmap"&&o.mindmapApp){let a=o.mindmapApp.debugStats();return Object.assign(d,a),{line:`${l} \xB7 \u8282\u70B9 ${a.nodes}/${a.mounted} \xB7 \u961F\u5217 ${a.queue}`,raw:d,createdTotal:Number(a.createdTotal)||0}}if(s==="slides"&&o.slidesApp){let a=o.slidesApp.debugStats();Object.assign(d,a);let c=a.lastFlipSettleMs>=0?`${a.lastFlipMs}/${a.lastFlipSettleMs}ms`:`${a.lastFlipMs}ms(\u8865)`;return{line:`${l} \xB7 \u9875 ${a.pages} \xB7 \u5757 ${a.blocks} \xB7 \u7F13\u5B58 ${a.cachedPages}p/${a.cmCount}cm \xB7 \u5F85\u6D4B ${a.measurePending} \xB7 \u586B\u5145 ${a.fillPendingBlocks}\u5757 \xB7 \u7FFB\u9875 ${c} \xB7 \u6D4B\u91CF ${a.lastMeasureMs}ms`,raw:d}}if(t){let a=t.viewportLineBlocks.length;return d.visibleLines=a,{line:`${l} \xB7 \u89C6\u53E3 ${a}\u884C`,raw:d}}return{line:l,raw:d}}var Un=10*1024*1024,Yi=["image/png","image/jpeg","image/gif","image/webp","image/svg+xml","image/bmp"],Xi=[".png",".jpg",".jpeg",".gif",".webp",".svg",".bmp"],q=new Map,Ke="";function Ji(t){t.dataTransfer?.types.includes("Files")&&(t.preventDefault(),t.stopPropagation(),t.dataTransfer.dropEffect="copy")}function Zi(t){let e=t.replace(/\\/g,"/").trim();return e.startsWith("./")||e.startsWith("../")||e.startsWith("/")?e:`./${e}`}function qn(t,e){let n=t.match(e);return n?n.length:0}function er(t){let e=qn(t,/!\[\[/g),n=qn(t,/!\[[^\]]*?\]\(/g);return e>n?"wiki":"markdown"}function tr(t,e,n){let i=Zi(t),r=e.trim().replace(/]/g,"\\]").replace(/\[/g,"\\[");if(n==="wiki"){let s=r.replace(/\|/g,"\\|");return s?`![[${i}|${s}]]
`:`![[${i}]]
`}return`![${r}](${i})
`}function nr(t,e,n){let i=t.dataTransfer?.files?.[0];if(!i)return;let r=Yi.includes(i.type),s="."+i.name.split(".").pop()?.toLowerCase(),l=Xi.includes(s);if(!r&&!l)return;if(t.preventDefault(),i.size>Un){n({type:"error",message:"\u753B\u50CF\u30B5\u30A4\u30BA\u304C\u5927\u304D\u3059\u304E\u307E\u3059\uFF08\u4E0A\u9650: 10MB\uFF09"});return}let d=e();if(!d)return;let a=d.posAtCoords({x:t.clientX,y:t.clientY});if(a===null)return;let c=new FileReader;c.onload=()=>{let p=c.result;q.set(i.name,{pos:a,altText:i.name}),n({type:"saveImage",data:p,fileName:i.name})},c.onerror=()=>{},c.readAsDataURL(i)}function ir(t,e,n){if(e.composing)return!1;let i=t.clipboardData?.items;if(!i)return!1;let r=null;for(let c=0;c<i.length;c++)if(i[c].type.startsWith("image/")){r=i[c];break}if(!r)return!1;let s=r.getAsFile();if(!s)return!1;if(t.preventDefault(),s.size>Un)return n({type:"error",message:"\u753B\u50CF\u30B5\u30A4\u30BA\u304C\u5927\u304D\u3059\u304E\u307E\u3059\uFF08\u4E0A\u9650: 10MB\uFF09"}),!0;let l=rr(),d=e.state.selection.main.head,a=new FileReader;return a.onload=()=>{let c=a.result;q.set(l,{pos:d,altText:""}),n({type:"saveImage",data:c,fileName:l})},a.onerror=()=>{},a.readAsDataURL(s),!0}function Gn(t,e){document.body.addEventListener("dragenter",n=>{n.dataTransfer?.types.includes("Files")&&(n.preventDefault(),n.stopPropagation())},{capture:!0}),document.body.addEventListener("dragover",Ji,{capture:!0}),document.body.addEventListener("drop",n=>{n.dataTransfer?.types.includes("Files")&&(n.preventDefault(),n.stopPropagation()),nr(n,t,e)},{capture:!0})}function jn(t){return(e,n)=>ir(e,n,t)}function Kn(t,e){let n=e();if(!n)return;let i;for(let[a,c]of q){i=c,q.delete(a);break}let r=i?.pos??n.state.selection.main.head,s=i?.altText??"",l=er(n.state.doc.toString()),d=tr(t.relativePath,s,l);n.dispatch({changes:{from:r,insert:d}}),`${t.relativePath}${r}`}function Qn(t,e){e({type:"error",message:`\u753B\u50CF\u306E\u4FDD\u5B58\u306B\u5931\u6557\u3057\u307E\u3057\u305F: ${t.error}`});for(let n of q.keys()){q.delete(n);break}}function rr(){let t=new Date,e=s=>s.toString().padStart(2,"0"),n=`${t.getFullYear()}${e(t.getMonth()+1)}${e(t.getDate())}`,i=`${e(t.getHours())}${e(t.getMinutes())}${e(t.getSeconds())}`,r=`paste-${n}-${i}`;if(Ke===r){let s=t.getMilliseconds().toString().padStart(3,"0");return Ke=r,`${r}-${s}.png`}return Ke=r,`${r}.png`}function Yn(t){let e=performance.memory;return{heapUsedMB:e?Math.round(e.usedJSHeapSize/1048576):-1,heapTotalMB:e?Math.round(e.totalJSHeapSize/1048576):-1,domNodes:document.getElementsByTagName("*").length,docKB:Math.round(t.docLength/1024),docLines:t.docLines,mode:t.mode,map:t.mapStats,slides:t.slidesStats??null,caches:{mermaidSvg:Et.size,mermaidHeight:wt.size,mermaidPending:St.size,widgetHeight:xt.size,mathScale:Mt(),openScale:vt(),...Ht(),...bt()}}}function xe(t){let e=document.getElementById("boot-status");if(!e)return;let n=e.querySelector(".boot-status-detail");n&&(n.textContent=t)}function Xn(){document.getElementById("boot-status")?.setAttribute("hidden","true")}function Jn(){window.addEventListener("error",t=>{let e=t.error instanceof Error?t.error.message:t.message;if(e.includes("ResizeObserver loop"))return;let n=t.error instanceof Error?t.error.stack:void 0;h("ERROR",`Global error captured: message=${e}, source=${t.filename}, line=${t.lineno}, column=${t.colno}`),o.messageSender.sendError(e,n,"WEBVIEW_GLOBAL_ERROR")}),window.addEventListener("unhandledrejection",t=>{let e=t.reason instanceof Error?t.reason.message:String(t.reason),n=t.reason instanceof Error?t.reason.stack:void 0;h("ERROR",`Unhandled promise rejection captured: ${e}`),o.messageSender.sendError(e,n,"WEBVIEW_UNHANDLED_REJECTION")})}function Qe(t){h("INFO",`Sending READY to extension: source=${t}, ctx.hasReceivedInit=${o.hasReceivedInit}`),o.messageSender.sendReady()}function Se(t,e){setTimeout(()=>{if(o.hasReceivedInit){h("DEBUG",`READY retry skipped because INIT arrived: attempt=${e}`);return}h("WARN",`INIT not received yet, retrying READY: attempt=${e}, delayMs=${t}`),xe(`Webview \u811A\u672C\u5DF2\u8FD0\u884C\uFF0C\u4F46\u8FD8\u6CA1\u6709\u6536\u5230 INIT\uFF0C\u6B63\u5728\u7B2C ${e} \u6B21\u91CD\u53D1 READY\u3002`),Qe(`retry-${e}`)},t)}function Ye(t,e){if(o.hasInitialized){h("DEBUG",`Webview initialize skipped because it already ran: source=${t}`);return}o.hasInitialized=!0,xe(`Webview \u811A\u672C\u5DF2\u8FD0\u884C\uFF0C\u521D\u59CB\u5316\u6765\u6E90\uFF1A${t}\uFF0C\u6B63\u5728\u7B49\u5F85\u6269\u5C55\u4FA7 INIT\u3002`),h("INFO",`Running Webview initialize: source=${t}`),e()}var X=class extends Error{constructor(e){super(`Cannot ${e}: Editor is not initialized. Call create() first.`),this.name="EditorNotReadyError"}},Xe=class extends Error{constructor(){super("Container element is required and must be a valid HTMLElement."),this.name="InvalidContainerError"}},Ce=class t{container;view=null;onChangeCallback;onSelectionChangeCallback;onViewportLineChangeCallback;viewportLineFrame=null;lastReportedViewportLine=null;suppressOnChange=!1;editableCompartment=new H;livePreviewCompartment=new H;themeCompartment=new H;themeObserver=null;lineWrappingCompartment=new H;lineNumbersCompartment=new H;activeLineCompartment=new H;whitespaceCompartment=new H;pasteHandler=null;fontScaleChangeHandler=null;fontScale=1;lineGutterGap=Number.NaN;static MIN_FONT_SCALE=.5;static MAX_FONT_SCALE=2;static FONT_SCALE_STEP=.1;constructor(e){if(!e)throw new Xe;this.container=e}applyFontScale(){this.container.style.setProperty("--livewritemd-font-scale",this.fontScale.toFixed(2))}adjustFontScale(e){let n=this.fontScale,i=e<0?1:-1,r=this.fontScale+i*t.FONT_SCALE_STEP;this.fontScale=Math.min(t.MAX_FONT_SCALE,Math.max(t.MIN_FONT_SCALE,r)),this.applyFontScale(),this.fontScale!==n&&this.fontScaleChangeHandler?.(this.fontScale)}scheduleViewportLineReport(e){this.onViewportLineChangeCallback&&this.viewportLineFrame===null&&(this.viewportLineFrame=window.requestAnimationFrame(()=>{this.viewportLineFrame=null,this.reportViewportLine(e)}))}reportViewportLine(e){if(!this.onViewportLineChangeCallback)return;let n=e.lineBlockAtHeight(e.scrollDOM.scrollTop),i=e.state.doc.lineAt(n.from).number;i!==this.lastReportedViewportLine&&(this.lastReportedViewportLine=i,this.onViewportLineChangeCallback(i))}create(e=""){return Dn(this,e)}destroy(){this.themeObserver&&(this.themeObserver.disconnect(),this.themeObserver=null),this.view&&(this.viewportLineFrame!==null&&(window.cancelAnimationFrame(this.viewportLineFrame),this.viewportLineFrame=null),this.view.destroy(),this.view=null),this.onChangeCallback=void 0,this.onViewportLineChangeCallback=void 0,this.pasteHandler=null,this.fontScaleChangeHandler=null,this.suppressOnChange=!1,this.lastReportedViewportLine=null}setContent(e){if(!this.view)throw new X("setContent");if(this.view.composing){`${e.length}`;return}this.suppressOnChange=!0;try{if(this.view.state.doc.toString()===e){`${e.length}`;return}let n=this.view.state.doc.length,i=this.view.state.selection.main.head,r=Math.min(i,e.length),s=this.view.scrollDOM.scrollTop;`${n}${e.length}${i}${r}${this.view.hasFocus}`,this.view.dispatch({changes:{from:0,to:n,insert:e},selection:{anchor:r},annotations:ie.addToHistory.of(!1)}),`${this.view.hasFocus}`,this.view.scrollDOM.scrollTop=s}finally{this.suppressOnChange=!1}}getContent(){if(!this.view)throw new X("getContent");return this.view.state.doc.toString()}getCurrentLine(){if(!this.view)throw new X("getCurrentLine");return this.view.state.doc.lineAt(this.view.state.selection.main.head).number}onChange(e){this.onChangeCallback=e}onSelectionChange(e){this.onSelectionChangeCallback=e}onViewportLineChange(e){this.onViewportLineChangeCallback=e,this.view&&this.reportViewportLine(this.view)}setPasteHandler(e){this.pasteHandler=e}setFontScaleChangeHandler(e){this.fontScaleChangeHandler=e}getView(){return this.view}isReady(){return this.view!==null}isEditable(){return this.view?this.view.state.facet(E.editable):!1}focus(){this.view&&this.view.focus()}getViewportMiddleLine(){if(!this.view)return null;let e=this.view.scrollDOM,n=e.clientHeight;if(n<=0)return null;let i=this.view.lineBlockAtHeight(e.scrollTop+n/2);return this.view.state.doc.lineAt(i.from).number}scrollToLine(e){if(!this.view||!Number.isFinite(e)||e<1)return;let n=Math.min(this.view.state.doc.lines,Math.floor(e)),i=this.view.state.doc.line(n);this.view.dispatch({selection:{anchor:i.from},effects:E.scrollIntoView(i.from,{y:"start"})}),this.view.focus()}revealLine(e){if(!this.view||!Number.isFinite(e)||e<1)return;let n=Math.min(this.view.state.doc.lines,Math.floor(e)),i=this.view.state.doc.line(n);this.view.dispatch({effects:E.scrollIntoView(i.from,{y:"center"})})}setEditable(e){this.view&&this.view.dispatch({effects:this.editableCompartment.reconfigure(E.editable.of(e))})}setMode(e){if(!this.view)return;let n=e!=="viewer",i=e!=="source";this.view.dispatch({effects:[this.editableCompartment.reconfigure(E.editable.of(n)),this.livePreviewCompartment.reconfigure(i?[K(),e==="live"?ve:[]]:[])]})}applySettings(e){if(!this.view)return;this.fontScale=Math.min(t.MAX_FONT_SCALE,Math.max(t.MIN_FONT_SCALE,e.fontScale)),this.view.dispatch({effects:this.lineNumbersCompartment.reconfigure(e.lineNumbers?[le(),be]:[])}),this.view.dispatch({effects:this.lineWrappingCompartment.reconfigure(e.wordWrap?E.lineWrapping:[])}),this.view.dispatch({effects:[this.activeLineCompartment.reconfigure(f.getBoolean("highlightActiveLine")?ae():[]),this.whitespaceCompartment.reconfigure([se(),f.getBoolean("highlightWhitespace")?de():[]])]});let n=this.container,i=e.readableLineLength>0?`${e.readableLineLength}px`:"100%";n.style.setProperty("--livewritemd-max-width",i),Number.isFinite(e.lineGutterGap)&&e.lineGutterGap!==this.lineGutterGap&&(Number.isNaN(this.lineGutterGap)||this.view.dispatch({effects:pe.of(null)}),this.lineGutterGap=e.lineGutterGap),this.applyFontScale()}};var Le=new WeakMap;function si(t,e){let n=o.editor?.getView();if(!t||!n)return e;let i=Le.get(n);if(Le.delete(n),i?.doc!==n.state.doc)return e;let r=e===null?null:n.state.doc.line(Math.min(e+1,n.state.doc.lines)).from,s=Q(n,i.ranges);return s?(o.debouncedSendContentChange.flush(),r===null?null:n.state.doc.lineAt(s.mapPos(r,1)).number-1):e}function F(){let t=document.getElementById("editor");return t||(t=document.createElement("div"),t.id="editor",document.body.appendChild(t)),t}function Te(){return document.getElementById("mindmap")}function Me(){return document.getElementById("slides")}function ai(t){try{return(decodeURIComponent(t.split("?")[0]??t).split(/[\\/]/).pop()??"").replace(/\.(md|markdown)$/i,"")}catch{return(t.split(/[\\/]/).pop()??"").replace(/\.(md|markdown)$/i,"")}}function ke(){return{mindmapTheme:f.getString("mindmapTheme")||"auto",mindmapDefaultExpandLevel:f.getNumber("mindmapDefaultExpandLevel"),mindmapNodeMaxWidth:f.getNumber("mindmapNodeMaxWidth")||20,mindmapNodeMaxLines:f.getNumber("mindmapNodeMaxLines")||3,mindmapCodeWidth:f.getNumber("mindmapCodeWidth")||60,mindmapGestureCrisp:f.getBoolean("mindmapGestureCrisp"),mindmapInternalLinks:f.getBoolean("mindmapInternalLinks"),quickCardEnabled:f.getBoolean("quickCardEnabled"),quickCardWidth:f.getNumber("quickCardWidth")||280}}function J(t,e="mindmap"){let n=o.editor?.getView();if(!n){h("WARN",`${e} edit: CodeMirror view is not ready, sending content directly`),o.debouncedSendContentChange(t),o.debouncedSendContentChange.flush();return}let i=n.state.doc.toString();if(i===t)return;let r=0,s=Math.min(i.length,t.length);for(;r<s&&i.charCodeAt(r)===t.charCodeAt(r);)r+=1;let l=i.length,d=t.length;for(;l>r&&d>r&&i.charCodeAt(l-1)===t.charCodeAt(d-1);)l-=1,d-=1;let a=n.state.update({changes:{from:r,to:l,insert:t.slice(r,d)}});if(e!=="live"){let c=Le.get(n),p=c?.doc===n.state.doc?c.ranges.map(u=>({from:a.changes.mapPos(u.from,-1),to:a.changes.mapPos(u.to,1)})):[];p.push({from:r,to:d}),Le.set(n,{doc:a.newDoc,ranges:p})}n.dispatch(a),o.debouncedSendContentChange.flush()}function Zn(t){J(t,"mindmap")}function ei(t){let e=o.editor?.getView();if(!e)return;(t==="undo"?Be(e):$e(e))&&o.mindmapApp?.setDocument(e.state.doc.toString(),o.mindmapFileName)}function ti(t){let e=o.editor?.getView();if(!e)return;(t==="undo"?Be(e):$e(e))&&o.slidesApp?.applyExternalText(e.state.doc.toString())}var Z={mode:"live",rail:null,loading:null,generation:0,refreshTimer:0,pendingMarkdown:null,resizeObserver:null,presentingObserver:null},I={mode:"slides",rail:null,loading:null,generation:0,refreshTimer:0,pendingMarkdown:null,resizeObserver:null,presentingObserver:null},$=null,Je=-1,U=null,B=null;function et(){return o.currentEditorMode==="live"?Z:o.currentEditorMode==="slides"?I:null}function Ze(t){return!(o.currentEditorMode!==t.mode||!f.getBoolean("quickCardEnabled")||!o.editor?.isReady()||t.mode==="slides"&&(!o.slidesApp||document.getElementById("slides")?.classList.contains("slides-presenting")))}function or(t){return t==="live"?document.getElementById("editor-pane"):document.querySelector("#slides .slides-stage-wrap")}function sr(t){return{getMarkdown:()=>o.editor?.getContent()??"",commit:e=>{J(e,t.mode),t.mode==="slides"&&o.slidesApp?.commitCardText(e),t.rail?.refresh(e)},getSettings:()=>({enabled:f.getBoolean("quickCardEnabled"),width:f.getNumber("quickCardWidth")||280}),getTheme:()=>o.currentTheme,codeLanguages:D,getFileName:()=>o.mindmapFileName,onResize:e=>{f.set("quickCardWidth",e),o.vscode.postMessage({type:L.UPDATE_SETTING,key:"quickCardWidth",value:e})},copyText:async e=>{try{return await Lt(e),!0}catch{try{return await navigator.clipboard.writeText(e),!0}catch{return!1}}},readText:async()=>{try{return await navigator.clipboard.readText()}catch{return""}},onCardDragPreview:t.mode==="live"?e=>{e?cr(e):G()}:void 0,onCardDropOnMap:t.mode==="live"?(e,n,i)=>{ur(e,n,i)}:void 0}}async function ar(t){let e=t==="live"?Z:I;if(e.rail)return e.rail;if(!Ze(e))return null;if(e.loading)return e.loading;let n=or(t);if(!n)return null;let i=e.generation;return e.loading=(async()=>{try{let[{QuickCardRail:r},{ensureMindMapCss:s}]=await Promise.all([import("./chunks/quickCardRail-6UBUULYB.js"),import("./chunks/styles-MZQ6SM2P.js")]);if(i!==e.generation||!Ze(e))return null;s();let l=new r(n,sr(e));return e.rail=l,l.setHostVisible(!0),l.refresh(),e.resizeObserver?.disconnect(),e.resizeObserver=new ResizeObserver(()=>e.rail?.relayout()),e.resizeObserver.observe(n),t==="slides"&&(ui(),dr(n)),l}catch(r){let s=r instanceof Error?r.message:String(r);return h("ERROR",`${t} quick cards init failed: ${s}`),null}finally{e.loading=null}})(),e.loading}function ni(t){t.generation+=1,t.loading=null,t.rail?.destroy(),t.rail=null,t.mode==="slides"&&U&&B&&(U.removeEventListener("pointerdown",B,!0),U=null,B=null),t.resizeObserver?.disconnect(),t.resizeObserver=null,t.presentingObserver?.disconnect(),t.presentingObserver=null,window.clearTimeout(t.refreshTimer),t.refreshTimer=0,t.pendingMarkdown=null}function li(){ni(Z),ni(I),G(),$?.remove(),$=null}function tt(t,e=!1){let n=et();n&&di(n,t,e)}function di(t,e,n=!1){t.rail&&(window.clearTimeout(t.refreshTimer),t.refreshTimer=0,t.pendingMarkdown=null,t.rail.refresh(e,n))}function ci(t){let e=et();e?.rail&&(e.pendingMarkdown=t,!e.refreshTimer&&(e.refreshTimer=window.setTimeout(()=>{e.refreshTimer=0;let n=e.pendingMarkdown;e.pendingMarkdown=null,e.rail?.refresh(n??void 0)},180)))}function lr(){Z.rail?.setHostVisible(!1),I.rail?.setHostVisible(!1),G()}function ui(){let t=I,e=document.getElementById("slides");e&&(t.presentingObserver?.disconnect(),t.presentingObserver=new MutationObserver(()=>A()),t.presentingObserver.observe(e,{attributes:!0,attributeFilter:["class"]}))}function dr(t){U&&B&&U.removeEventListener("pointerdown",B,!0),B=e=>{(e.target instanceof Element?e.target:null)?.closest(".lwm-qcards, .lwm-toolbar")&&o.slidesApp?.flushBlockEditSync()},U=t,t.addEventListener("pointerdown",B,!0)}function A(){ii(Z),ii(I)}function ii(t){if(!Ze(t)){t.rail?.setHostVisible(!1),t.mode==="live"&&G();return}if(!t.rail){ar(t.mode);return}t.rail.setHostVisible(!0),t.rail.applySettings(),di(t)}function cr(t){let e=document.getElementById("editor-pane"),n=o.editor?.getView();if(!e||!n)return;let i=n.posAtCoords({x:t.clientX,y:t.clientY});if(i===null){G();return}let r=n.state.doc.lineAt(i);if(r.number===Je&&$?.isConnected)return;let s=n.coordsAtPos(r.from);if(!s){G();return}let l=$;(!l||!l.isConnected)&&(l=document.createElement("div"),l.className="lwm-qcards-live-dropmark",e.appendChild(l),$=l);let d=e.getBoundingClientRect(),a=n.contentDOM.getBoundingClientRect(),c=Math.max(0,a.left-d.left);Je=r.number,l.style.display="block",l.style.left=`${Math.round(c)}px`,l.style.width=`${Math.round(Math.max(0,Math.min(a.width,d.width-c)))}px`,l.style.top=`${Math.round(s.top-d.top)}px`}function G(){Je=-1,$&&($.style.display="none")}async function ur(t,e,n){let i=o.editor?.getView();if(!i)return;let r=i.posAtCoords({x:e,y:n});if(r===null)return;let s=i.state.doc.toString(),l=i.state.doc.lineAt(r).number-1,{parseQuickCards:d,deleteQuickCard:a}=await import("./chunks/staging-P7TSIRJE.js"),c=o.editor?.getView();if(!c||c.state.doc.toString()!==s)return;let p=d(s)[t];if(!p||!p.text.trim()||l>=p.fromLine&&l<=p.toLine)return;let u=s.split(`
`),m=p.fromLine;for(;m>0&&u[m-1].trim()==="";)m-=1;let g=p.toLine+1;for(;g<u.length&&u[g].trim()==="";)g+=1;let v=m>0&&g<u.length?1:0,y=p.toLine-p.fromLine+1+(p.fromLine-m)+(g-p.toLine-1)-v,S;l<m?S=l:l>=g?S=l-y:g>=u.length?S=Number.MAX_SAFE_INTEGER:S=m;let C=a(s,t),x=pr(C,S,p.text);x!==s&&J(x,"live")}function pr(t,e,n){let i=t.split(`
`),r=Math.max(0,Math.min(e,i.length)),s=n.replace(/\r\n?/g,`
`).split(`
`),l=i.slice(0,r),d=l[l.length-1];d!==void 0&&d.trim()!==""&&l.push(""),l.push(...s);let a=i.slice(r),c=a[0];return c!==void 0&&c.trim()!==""&&l.push(""),l.push(...a),l.join(`
`)}function mr(t){let e=et(),n=e?.rail;if(!e||!n)return;let i=t.target instanceof Element?t.target:null;if(e.mode==="slides"&&i?.closest(".cm-editor")&&!i.closest(".lwm-qcards"))return;if((t.ctrlKey||t.metaKey)&&!t.altKey&&t.key.toLowerCase()==="s"&&n.debugState().editing){t.preventDefault(),t.stopPropagation(),n.flushEdit(),o.vscode.postMessage({type:L.SAVE_DOCUMENT,content:o.editor?.getContent()??""});return}let r=!!i?.closest(".lwm-qcards"),s=!!i?.closest(".cm-editor");if(!r&&!s&&i?.closest('input, textarea, select, button, [contenteditable="true"], .fms-window, .outline-pane')||(n.handleKey(t),e.mode!=="slides"))return;let l=n.debugState();l.activeIndex===null||l.editing||i?.closest(".cm-editor")||t.ctrlKey||t.metaKey||t.altKey||(t.key==="ArrowLeft"||t.key==="ArrowRight"||t.key==="PageUp"||t.key==="PageDown"||t.key==="Home"||t.key==="End"||t.key===" "||t.key==="t"||t.key==="T")&&(t.preventDefault(),t.stopPropagation())}window.addEventListener("keydown",mr,!0);async function nt(){let t=Te(),e=F(),n=o.editor?.getViewportMiddleLine()??null;if(e.hidden=!0,t.hidden=!1,!o.mindmapApp){let{MindMapApp:i}=await import("./chunks/mindmapApp-NESWADCT.js");o.mindmapApp=new i(t,{onEdit:Zn,onSave:r=>{Zn(r),o.vscode.postMessage({type:L.SAVE_DOCUMENT,content:r})},onUndo:()=>ei("undo"),onRedo:()=>ei("redo"),codeLanguages:D,onSelectLine:r=>o.outlinePanel?.setActiveLine(r),onExport:r=>{o.vscode.postMessage({type:"saveMindmapExport",...r})},onPersistSetting:(r,s)=>{f.set(r,s),o.vscode.postMessage({type:L.UPDATE_SETTING,key:r,value:s})},onSwitchMode:r=>o.messageSender.sendEditorAction("setMode",r)}),o.mindmapApp.setTheme(o.currentTheme),o.mindmapApp.setSettings(ke())}o.editor&&o.editor.isReady()&&o.mindmapApp.setDocument(o.editor.getContent(),o.mindmapFileName),await o.mindmapApp.whenReady(),o.mindmapApp.setActive(!0),n!==null&&o.mindmapApp.focusLineFromEditor(n-1),h("INFO","Mindmap mode activated")}function ri(t=!1){let e=Te(),n=e.hidden?null:o.mindmapApp?.getFocusLine0()??null;e.hidden=!0,F().hidden=!1,o.mindmapApp?.setActive(!1);let i=si(t,n);requestAnimationFrame(()=>{o.editor?.getView()?.requestMeasure(),i!==null&&o.editor?.scrollToLine(i+1)})}async function it(){let t=Me(),e=F(),n=o.editor&&o.editor.isReady()?Math.max(0,o.editor.getCurrentLine()-1):null;if(e.hidden=!0,t.hidden=!1,!o.slidesApp){let{SlidesApp:i}=await import("./chunks/slidesApp-SVWD5YLS.js");o.slidesApp=new i(t,{onEdit:r=>{J(r,"slides"),I.rail?.refresh(r)},onSave:r=>{J(r,"slides"),o.vscode.postMessage({type:L.SAVE_DOCUMENT,content:r})},onPersistSetting:(r,s)=>{f.set(r,s),o.vscode.postMessage({type:L.UPDATE_SETTING,key:r,value:s})},onUndo:()=>ti("undo"),onRedo:()=>ti("redo"),codeLanguages:D,onPagesChange:()=>o.outlinePanel?.refresh(),onActiveLineChange:r=>{r!==null&&o.outlinePanel?.setActiveLine(r+1)},onOpenPresentation:(r,s,l)=>{o.vscode.postMessage({type:L.SLIDES_FULLSCREEN,content:r,startLine:s,fontSize:l})},onSwitchMode:r=>o.messageSender.sendEditorAction("setMode",r)}),o.slidesApp.setEditorTheme(o.currentTheme),o.slidesApp.applySettings()}o.outlinePanel?.setMetaProvider(i=>o.slidesApp?.getOutlinePageLabel(i)??""),o.slidesApp.setDocument(o.editor?.getContent()??"",o.mindmapFileName),o.slidesApp.setActive(!0,n),await o.slidesApp.whenReady(),ui(),A(),h("INFO","Slides mode activated")}function oi(t=!1){let e=Me();I.rail?.setHostVisible(!1);let n=e.hidden?null:o.slidesApp?.getCurrentLine0()??null;o.slidesApp?.setActive(!1),o.outlinePanel?.setMetaProvider(null),e.hidden=!0,F().hidden=!1;let i=si(t,n);requestAnimationFrame(()=>{let r=o.editor?.getView();r?.requestMeasure(),r&&r.dispatch({effects:pe.of(null)}),i!==null&&o.editor?.scrollToLine(i+1)})}async function pi(t){let e=o.currentEditorMode;if(o.currentEditorMode=t,o.selectionToolbar?.hide(),lr(),t==="mindmap"){oi(),await nt();return}if(t==="slides"){ri(),await it();return}let n=t==="live"&&(e==="mindmap"||e==="slides");if(n&&o.editor?.setMode("live"),oi(n&&e==="slides"),ri(n&&e==="mindmap"),o.editor&&o.editor.isReady()){n||o.editor.setMode(t);let i=r=>r==="live"||r==="viewer"||r==="source";if(e!==t&&i(e)&&i(t)){let r=o.editor.getCurrentLine();requestAnimationFrame(()=>{o.editor?.getView()?.requestMeasure(),o.editor?.revealLine(r)})}}A()}function mi(){let t=getComputedStyle(document.documentElement).getPropertyValue("--livewritemd-outline-width"),e=Number.parseFloat(t);return!Number.isFinite(e)||e<=0?280:Math.round(e)}function rt(){if(!(!o.editor||!o.editor.isReady()))try{o.outlinePanel?.setActiveLine(o.editor.getCurrentLine())}catch(t){let e=t instanceof Error?t.message:String(t);h("ERROR",`Sync outline active line skipped: ${e}`)}}function Ae(t){return t instanceof Element?!!t.closest('.cm-search, input, textarea, select, button, [contenteditable="true"], [role="textbox"]'):!1}var ee=class{currentTheme;constructor(e="dark"){this.currentTheme=e,this.applyThemeToDOM()}setTheme(e){this.currentTheme=e,this.applyThemeToDOM()}getCurrentTheme(){return this.currentTheme}applyThemeToDOM(){document.body.setAttribute("data-theme",this.currentTheme)}};function ot(){return{search:[],replace:[]}}function fi(t){let e=t.trim();return e.length>0?e:null}function hi(t){if(!Array.isArray(t))return[];let e=new Set,n=[];for(let i of t){if(typeof i!="string")continue;let r=fi(i);!r||e.has(r)||(e.add(r),n.push(r))}return n.slice(0,20)}function st(t){if(!t||typeof t!="object")return ot();let e=t;return{search:hi(e.search),replace:hi(e.replace)}}function gi(t,e,n){let i=fi(n);if(!i)return t;let s=[i,...t[e].filter(l=>l!==i)].slice(0,20);return{search:e==="search"?s:t.search,replace:e==="replace"?s:t.replace}}var hr=0,at=class{view;historyState;onChange;searchListEl;replaceListEl;searchListId;replaceListId;handleRootEvent=e=>{if(this.destroyed)return;let n=e.target instanceof HTMLInputElement?e.target:null;if(!n)return;let i=this.resolveInputKind(n);i&&(e.type==="keydown"&&e.key!=="Enter"||(e.type==="change"||e.type==="keydown")&&this.recordHistory(i,n.value))};observer;destroyed=!1;constructor(e,n,i){this.view=e,this.onChange=i,this.historyState=st(n);let r=++hr;this.searchListId=`livewritemd-search-history-search-${r}`,this.replaceListId=`livewritemd-search-history-replace-${r}`,this.searchListEl=document.createElement("datalist"),this.searchListEl.id=this.searchListId,this.searchListEl.hidden=!0,this.replaceListEl=document.createElement("datalist"),this.replaceListEl.id=this.replaceListId,this.replaceListEl.hidden=!0,this.mountHistoryLists(),this.renderHistoryLists(),this.syncPanelInputs(),this.view.dom.addEventListener("change",this.handleRootEvent,!0),this.view.dom.addEventListener("keydown",this.handleRootEvent,!0),this.observer=new MutationObserver(()=>{this.syncPanelInputs()}),this.observer.observe(this.view.dom,{childList:!0,subtree:!0})}setHistory(e){this.destroyed||(this.historyState=st(e),this.renderHistoryLists(),this.syncPanelInputs())}destroy(){this.destroyed||(this.destroyed=!0,this.view.dom.removeEventListener("change",this.handleRootEvent,!0),this.view.dom.removeEventListener("keydown",this.handleRootEvent,!0),this.observer.disconnect(),this.searchListEl.remove(),this.replaceListEl.remove())}mountHistoryLists(){this.view.dom.append(this.searchListEl,this.replaceListEl)}renderHistoryLists(){this.renderList(this.searchListEl,this.historyState.search),this.renderList(this.replaceListEl,this.historyState.replace)}renderList(e,n){e.replaceChildren(...n.map(i=>{let r=document.createElement("option");return r.value=i,r}))}resolveInputKind(e){let n=e.getAttribute("name");return n==="search"?"search":n==="replace"?"replace":null}recordHistory(e,n){let i=gi(this.historyState,e,n);this.areHistoryStatesEqual(this.historyState,i)||(this.historyState=i,this.renderHistoryLists(),this.onChange(this.historyState))}syncPanelInputs(){let e=this.view.dom.querySelector('.cm-search input[name="search"]');e&&e.setAttribute("list",this.searchListId);let n=this.view.dom.querySelector('.cm-search input[name="replace"]');n&&n.setAttribute("list",this.replaceListId)}areHistoryStatesEqual(e,n){return this.areHistoryListsEqual(e.search,n.search)&&this.areHistoryListsEqual(e.replace,n.replace)}areHistoryListsEqual(e,n){if(e.length!==n.length)return!1;for(let i=0;i<e.length;i+=1)if(e[i]!==n[i])return!1;return!0}};function vi(t,e,n){let i=e??ot();return new at(t,i,n)}async function bi(t,e,n,i,r,s,l,d){o.hasReceivedInit=!0,xe("\u5DF2\u6536\u5230 INIT\uFF0C\u6B63\u5728\u521B\u5EFA CodeMirror \u7F16\u8F91\u5668\u3002"),h("INFO",`INIT received: contentLength=${t.length}, theme=${e}`),await new Promise(a=>setTimeout(a,0)),o.currentTheme=e,o.mindmapFileName=ai(n);try{o.searchHistoryController?.destroy(),o.searchHistoryController=null,o.currentDocumentUri=n,f.replaceAll(d??{}),_(),Number.isFinite(l??NaN)&&o.outlinePanel?.setWidth(l);let a=F();h("INFO",`Editor host prepared: id=${a.id}, childCount=${a.childElementCount}, documentUri=${n}`),li(),o.editor&&(h("DEBUG","Destroying existing CodeMirror ctx.editor before INIT rebuild"),o.editor.destroy(),o.editor=null),o.mindmapApp?.destroy(),o.mindmapApp=null,Te().hidden=!0,o.slidesApp?.destroy(),o.slidesApp=null,Me().hidden=!0,F().hidden=!1,h("INFO","Creating CodeMirror ctx.editor instance"),o.editor=new Ce(a),o.editor.setFontScaleChangeHandler(u=>{o.messageSender.sendFontScaleChange(u),o.slidesApp?.applySettings()}),o.editor.onSelectionChange(u=>{o.outlinePanel?.setActiveLine(u)}),o.editor.onViewportLineChange(u=>{o.outlinePanel?.setActiveLine(u)}),h("INFO",`Calling CodeMirrorEditor.create: contentLength=${t.length}`),await o.editor.create(t),h("INFO","CodeMirrorEditor.create completed"),o.searchHistoryController?.destroy();let c=o.editor.getView();if(!c)throw new Error("Cannot initialize search history controller: ctx.editor view is missing.");if(o.searchHistoryController=vi(c,i,u=>{o.messageSender.sendSearchHistoryChange(u)}),Xn(),o.currentEditorMode=s??"live",o.editorContextMenu?.attach(o.editor.getView()?.contentDOM??null),o.editor.onChange(u=>{o.debouncedSetOutlineContent(u),o.debouncedSendContentChange(u),ci(u)}),o.outlinePanel?.setContent(t),rt(),Number.isFinite(l??NaN)&&o.outlinePanel?.setWidth(l),o.themeManager?o.themeManager.setTheme(e):o.themeManager=new ee(e),Oe(e),o.editor.isReady()){let u=o.editor.view;u&&Ve(u,e)}Gn(()=>o.editor?.getView()??null,u=>o.vscode.postMessage(u));let p=jn(u=>o.vscode.postMessage(u));o.editor.setPasteHandler(p),r&&(o.editor.applySettings(r),h("INFO",`Settings applied: lineNumbers=${r.lineNumbers}, wordWrap=${r.wordWrap}, readableLineLength=${r.readableLineLength}, fontScale=${r.fontScale}`)),s==="mindmap"?(await nt(),o.currentEditorMode="mindmap",h("INFO","Default ctx.editor mode applied: mindmap")):s==="slides"?(await it(),o.currentEditorMode="slides",h("INFO","Default ctx.editor mode applied: slides")):s&&s!=="live"&&(o.editor.setMode(s),o.currentEditorMode=s,h("INFO",`Default ctx.editor mode applied: ${s}`)),document.getElementById("editor-pane")?.setAttribute("data-lwm-theme",e),A(),h("INFO","CodeMirror ctx.editor initialized successfully")}catch(a){let c=a instanceof Error?a.message:String(a),p=a instanceof Error?a.stack:void 0;h("ERROR",`Editor initialization failed: ${c}`),o.messageSender.sendError(c,p,"EDITOR_INIT_ERROR")}}function yi(t){if(h("DEBUG",`UPDATE received: contentLength=${t.length}`),`${t.length}${o.editor?.isReady()}`,!o.editor||!o.editor.isReady()){h("ERROR","Cannot update: ctx.editor not ready");return}try{o.editor.setContent(t),o.outlinePanel?.setContent(t),o.mindmapApp?.setDocument(t,o.mindmapFileName),o.slidesApp?.setDocument(t,o.mindmapFileName),tt(t),rt(),h("DEBUG","UPDATE applied successfully"),document.getElementById("reload-content")?.classList.remove("spinning")}catch(e){let n=e instanceof Error?e.message:String(e),i=e instanceof Error?e.stack:void 0;h("ERROR",`Update failed: ${n}`),o.messageSender.sendError(n,i,"SYNC_ERROR")}}function Ei(t){h("DEBUG",`THEME_CHANGE received: theme=${t}`),o.currentTheme=t,o.mindmapApp?.setTheme(t),o.slidesApp?.setEditorTheme(t),document.getElementById("editor-pane")?.setAttribute("data-lwm-theme",t),tt(void 0,!0);try{if(o.themeManager?o.themeManager.setTheme(t):o.themeManager=new ee(t),Oe(t),o.editor&&o.editor.isReady()){let e=o.editor.view;e&&Ve(e,t)}h("DEBUG","Theme applied successfully")}catch(e){let n=e instanceof Error?e.message:String(e);h("ERROR",`Theme change failed: ${n}`)}}Ct(t=>o.vscode.postMessage(t));h("WARN",`[build] webview ${rn}`);Jn();h("INFO","Webview script loaded and diagnostics registered");window.livewritemdLog=h;window.__vscodeApi=o.vscode;function wa(){return o.currentDocumentUri}function xa(){return o.vscode}function Sa(){return o.editor}function Ca(){return o.themeManager}var fr=new Set(["heading","list","para","quote"]),gr=new Set(["heading","para","list","quote"]);function vr(){let t=o.currentEditorMode;if(t==="mindmap"){let n=o.mindmapApp,i=n?.editSession;if(!n||!i||i.display.destroyed)return null;let r=fr.has(i.kind);return{view:i.display.view,mode:t,allowInline:r,allowBlockOps:!1,allowLinkEditing:!1,showSplit:!0,canSplit:()=>r&&!!n.splitCapture,onSplit:s=>{let l=n.splitCapture;l&&n.splitSelection(l,s),o.selectionToolbar?.hide()}}}if(t==="slides"){let n=o.slidesApp,i=n?.getEditingView()??null;return!n||!i?null:{view:i,mode:t,allowInline:gr.has(n.getEditingKind()??""),allowBlockOps:!1,allowLinkEditing:!1,showSplit:!1,canSplit:()=>!1,onSplit:()=>{}}}let e=o.editor?.getView()??null;return e?{view:e,mode:t,allowInline:!0,allowBlockOps:!0,allowLinkEditing:!0,showSplit:!1,canSplit:()=>!1,onSplit:()=>{}}:null}function wi(){h("INFO",`Webview initializing: readyState=${document.readyState}, hasEditor=${!!document.getElementById("editor")}`),on(_n),_();let t=document.getElementById("outline-pane"),e=document.getElementById("outline-content"),n=document.getElementById("outline-resizer");t&&e&&n?(o.outlinePanel=new ge(t,e,n,{initialWidth:mi(),onWidthChange:d=>{o.vscode.postMessage({type:L.OUTLINE_WIDTH_CHANGE,width:d})},onNavigateToLine:d=>{o.currentEditorMode==="mindmap"&&o.mindmapApp&&o.mindmapApp.selectNodeAtLine(d-1)||o.currentEditorMode==="slides"&&o.slidesApp&&o.slidesApp.goToLine(d-1)||o.editor?.scrollToLine(d)},isEditable:()=>o.editor?.isEditable()??!1,getDocument:()=>o.editor?.getContent()??"",onApplyHeadingEdits:d=>{let a=o.editor?.getView();!a||d.length===0||a.dispatch({changes:d})}}),we.registerChangeHandler((d,a)=>{o.vscode.postMessage({type:L.UPDATE_SETTING,key:d,value:a}),(d.startsWith("mindmap")||d.startsWith("quickCard"))&&o.mindmapApp&&o.mindmapApp.setSettings(ke()),d.startsWith("quickCard")&&A(),d.startsWith("slides")&&o.slidesApp&&o.slidesApp.applySettings(),d==="perfMonitor"&&_()}),h("INFO","Outline panel initialized")):h("ERROR","Outline panel DOM is missing, right-side outline is unavailable"),o.editorContextMenu=new $t({onInsertImage:()=>o.messageSender.sendEditorAction("insertImage"),canFormatLayout:()=>o.editor?.isEditable()??!1,onFormatLayout:()=>{let d=o.editor?.getView();if(!d)return;let a=d.state.selection.ranges.filter(c=>!c.empty);Q(d,a.length>0?a:void 0),d.focus()},onExportAsHtml:()=>o.messageSender.sendEditorAction("exportAsHtml"),onExportAsPdf:()=>o.messageSender.sendEditorAction("exportAsPdf"),onDownloadRemoteImages:()=>o.messageSender.sendEditorAction("downloadRemoteImages"),onSwitchMode:d=>o.messageSender.sendEditorAction("setMode",d),getCurrentMode:()=>o.currentEditorMode,resolveTableContext:d=>{let a=o.editor?.getView();if(!a||!o.editor?.isEditable())return!1;let c=a.posAtCoords({x:d.clientX,y:d.clientY});if(c===null)return!1;let p=Rt(a.state,c);if(!p)return!1;let u=a.state.selection.main;return!u.empty&&u.from<=p.to&&p.from<=u.to||a.dispatch({selection:{anchor:p.from,head:p.to}}),!0},onTableCommand:d=>{let a=o.editor?.getView();a&&Dt(a,d,a.state.selection.main.from)}}),o.selectionToolbar=new Gt({resolveTarget:vr,isEnabled:()=>f.getBoolean("selectionToolbar"),onCopy:d=>qe(We()?Y(d):d)}),window.__lwmSelToolbar=o.selectionToolbar,window.addEventListener("message",d=>{let a=d.data;if(a?.type&&h("DEBUG",`Raw window message received: type=${a.type}`),a&&a.type==="init"&&(a.documentBaseUri&&(Ne(a.documentBaseUri),h("DEBUG",`documentBaseUri set: ${a.documentBaseUri}`)),typeof a.documentRelativePath=="string"&&(o.documentRelativePath=a.documentRelativePath,h("DEBUG",`documentRelativePath set: ${o.documentRelativePath}`)),a.settings&&o.editor&&o.editor.isReady()&&o.editor.applySettings(a.settings)),a&&a.type==="viewerMode"&&(o.editor&&o.editor.isReady()&&(o.editor.setEditable(!a.readOnly),h("INFO",`Viewer mode: ${a.readOnly?"ON":"OFF"}`)),a.readOnly?o.currentEditorMode="viewer":o.currentEditorMode==="viewer"&&(o.currentEditorMode="live"),A()),a&&a.type==="editorMode"&&pi(a.mode),a&&a.type==="settingsChange"&&(o.editor&&o.editor.isReady()&&a.settings&&(o.editor.applySettings(a.settings),h("INFO",`Settings updated: lineNumbers=${a.settings.lineNumbers}, wordWrap=${a.settings.wordWrap}, readableLineLength=${a.settings.readableLineLength}, fontScale=${a.settings.fontScale}`)),o.slidesApp?.applySettings(),o.selectionToolbar?.refresh()),a&&a.type==="outlineToggle"&&(o.outlinePanel?.toggleVisible(),h("INFO",`Outline visibility toggled: ${o.outlinePanel?.isOutlineVisible()}`)),a&&a.type==="imageSaved"&&Kn(a,()=>o.editor?.getView()??null),a&&a.type==="imageSaveError"&&Qn(a,c=>o.vscode.postMessage(c)),a&&a.type==="collectMemoryStats"){let c=o.editor?.getView();o.vscode.postMessage({type:"memoryStatsReport",stats:Yn({docLength:c?.state.doc.length??0,docLines:c?.state.doc.lines??0,mode:o.currentEditorMode,mapStats:o.mindmapApp?o.mindmapApp.debugStats():null,slidesStats:o.slidesApp?o.slidesApp.debugStats():null})})}});let i=new Bt({onInit:(d,a,c,p,u,m,g,v)=>{o.selectionToolbar?.hide(),bi(d,a,c,p,u,m,g,v)},onUpdate:yi,onThemeChange:Ei,onSettingsChange:d=>{d.allSettings&&f.replaceAll(d.allSettings),_(),o.mindmapApp?.setSettings(ke()),A(),d.settings&&o.editor?.isReady()&&o.editor.applySettings(d.settings),o.slidesApp?.applySettings(),o.selectionToolbar?.refresh(),h("INFO","Settings change applied")},onOpenSettings:()=>{we.open()},onSystemFonts:d=>{we.setSystemFonts(d)}});h("INFO","Registering WebviewMessageHandler listener"),i.setup(),h("INFO","WebviewMessageHandler listener registered"),Rn(),window.addEventListener("focus",()=>{if(h("DEBUG","Window focus event received"),o.currentEditorMode==="slides"){h("DEBUG","Editor focus restore skipped in slides mode");return}if(Ae(document.activeElement)){h("DEBUG","Editor focus restore skipped for interactive element");return}o.editor&&o.editor.isReady()&&(o.editor.focus(),h("DEBUG","Editor focus restored"))}),document.addEventListener("click",d=>{let a=d.target,c=document.getElementById("editor");if(c&&c.contains(a)){if(Ae(a))return;o.editor&&o.editor.isReady()&&setTimeout(()=>{Ae(document.activeElement)||o.editor?.focus()},10)}});let r=document.getElementById("reload-content");r&&r.addEventListener("click",()=>{r.classList.add("spinning"),o.vscode.postMessage({type:"reloadContent"}),setTimeout(()=>r.classList.remove("spinning"),3e3)});let s=document.getElementById("scroll-top"),l=document.getElementById("scroll-bottom");s&&s.addEventListener("click",()=>{let d=document.querySelector(".cm-scroller");d&&d.scrollTo({top:0,behavior:"instant"})}),l&&l.addEventListener("click",()=>{let d=document.querySelector(".cm-scroller");d&&d.scrollTo({top:d.scrollHeight,behavior:"instant"})}),Qe("initial"),Se(250,1),Se(1e3,2),Se(2500,3),h("INFO","READY handshake scheduled")}h("INFO",`Registering DOMContentLoaded listener: readyState=${document.readyState}`);document.readyState==="loading"?document.addEventListener("DOMContentLoaded",()=>Ye("DOMContentLoaded",wi)):Ye(`readyState-${document.readyState}`,wi);export{wa as getCurrentDocumentUri,Sa as getEditor,Ca as getThemeManager,xa as getVsCodeApi};
//# sourceMappingURL=webview.js.map
