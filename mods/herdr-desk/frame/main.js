// The window's own Win98 title bar (the layout's 18 px desk-frame block, a Win98 caption's height): "Herdr98_retro - <active space>",
// and the minimize / maximize (restore when maximized or full screen) / close buttons. The block is window_drag,
// so a press on the bar moves the window and a double-click maximizes; the buttons stop their own presses.
// macOS: the gradient fills the whole block, edge to edge. The system traffic lights sit over it at the layout's
// traffic_lights, so the bar leaves them room — except in full screen, where macOS hides them.

import {View,div} from "gpui-kit";
import {h_flex} from "gpui-base";
import {spaces,layout,run,settings,window as appWindow} from "herdr";
import {C,unit,root,gradient,control,win98Icon} from "../w98.js";

export default class DeskFrame extends View{
 render(){
  const u=unit(),w=appWindow(),l=layout(),sp=spaces().find(s=>s.active),name=l?.title||"Herdr98_retro";
  const title=sp?`${name} - ${sp.name==="~"?"Home":sp.name}`:name,max=Boolean(w?.maximized||w?.fullscreen);
  const lights=w?.platform==="macos"&&!w.fullscreen;
  const zoom=Number(settings()?.zoom)||1;
  // Three 12 px buttons 20 px apart from traffic_lights x: about 60 px, plus a little air.
  const room=lights?((l?.traffic_lights?.[0]??8)+64)/zoom:u(3);
  const own=el=>el.on_mouse_down("left",(_,cx)=>cx.stop_propagation());
  const buttons=own(h_flex().relative().flex_none().items_center().gap(0)
   .child(control(u,"frame-min","min",()=>run("window.minimize",{}),"Minimize"))
   .child(control(u,"frame-max",max?"restore":"max",()=>run("window.maximize",{}),max?"Restore":"Maximize"))
   .child(div().pl(u(2)).child(control(u,"frame-close","close",()=>run("window.close",{}),"Close"))));
  return root(u,h_flex().id("desk-frame").relative().size_full().items_center().pl(room).pr(u(3)).gap(u(4)).bg(C.navy))
   .child(gradient(C.navy,C.blue))
   .child(div().relative().flex_none().child(win98Icon(u,"dos",16)))
   .child(div().relative().flex_1().min_w(0).truncate().font_weight(700).text_color(C.title).child(title))
   .child(buttons);
 }
}
