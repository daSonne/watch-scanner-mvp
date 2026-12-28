// The dial search runs independently of the viewfinder and its tap-to-track loop.
importScripts('dials.js');
self.onmessage = ({ data: { frame, epoch } }) => {
  self.postMessage({ boxes: self.findDials(frame), epoch });
};
