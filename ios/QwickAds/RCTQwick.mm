#import "RCTQwick.h"

#import <AVFoundation/AVFoundation.h>
#import <CoreLocation/CoreLocation.h>
#import <Network/Network.h>
#import <UIKit/UIKit.h>
#import <sys/utsname.h>

/** One download. The file is written piece by piece, so a broken one carries on where it stopped. */
@interface QwickDownload : NSObject
@property NSString *name;
@property NSFileHandle *out;
@property long long done, size, told;
@property NSString *code, *problem;
@property (copy) void (^end)(NSString *code, NSString *problem);
@end
@implementation QwickDownload
@end

@interface RCTQwick () <CLLocationManagerDelegate, NSURLSessionDataDelegate>
@end

@implementation RCTQwick {
  dispatch_queue_t _disk;
  NSURLSession *_api, *_net;
  NSMutableDictionary<NSNumber *, QwickDownload *> *_running;
  NSURL *_state, *_ads;
  nw_path_monitor_t _monitor;
  CLLocationManager *_places;
  CLLocation *_place, *_told;
  NSDate *_toldAt;
  NSTimer *_tick;
  RCTPromiseResolveBlock _asked;
  NSString *_network;
  BOOL _online;
}

+ (NSString *)moduleName { return @"Qwick"; }
+ (BOOL)requiresMainQueueSetup { return YES; }

- (instancetype)init {
  if (!(self = [super init])) return nil;
  _disk = dispatch_queue_create("com.qwickads.disk", DISPATCH_QUEUE_SERIAL);
  _running = [NSMutableDictionary new];
  _network = @"Offline";
  NSURL *base = [NSFileManager.defaultManager URLForDirectory:NSApplicationSupportDirectory inDomain:NSUserDomainMask appropriateForURL:nil create:YES error:nil];
  _state = [base URLByAppendingPathComponent:@"state" isDirectory:YES];
  _ads = [base URLByAppendingPathComponent:@"ads" isDirectory:YES];
  for (NSURL *d in @[ _state, _ads ]) [NSFileManager.defaultManager createDirectoryAtURL:d withIntermediateDirectories:YES attributes:nil error:nil];
  [_ads setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:nil]; // videos can always be fetched again

  NSURLSessionConfiguration *c = NSURLSessionConfiguration.ephemeralSessionConfiguration;
  c.timeoutIntervalForRequest = 30; c.timeoutIntervalForResource = 60;
  _api = [NSURLSession sessionWithConfiguration:c];
  NSURLSessionConfiguration *v = NSURLSessionConfiguration.ephemeralSessionConfiguration;
  v.timeoutIntervalForRequest = 30; v.URLCache = nil;
  NSOperationQueue *q = [NSOperationQueue new];
  q.maxConcurrentOperationCount = 1; q.underlyingQueue = _disk;
  _net = [NSURLSession sessionWithConfiguration:v delegate:self delegateQueue:q];

  __weak RCTQwick *me = self;
  _monitor = nw_path_monitor_create();
  nw_path_monitor_set_queue(_monitor, dispatch_get_main_queue());
  nw_path_monitor_set_update_handler(_monitor, ^(nw_path_t p) { [me path:p]; });
  nw_path_monitor_start(_monitor);
  dispatch_async(dispatch_get_main_queue(), ^{ [me begin]; });
  return self;
}
- (void)begin {
  UIDevice.currentDevice.batteryMonitoringEnabled = YES;
  _places = [CLLocationManager new];
  _places.delegate = self;
  _places.desiredAccuracy = kCLLocationAccuracyNearestTenMeters;
  _places.distanceFilter = 25;
  _places.pausesLocationUpdatesAutomatically = NO;
  __weak RCTQwick *me = self;
  _tick = [NSTimer scheduledTimerWithTimeInterval:10 repeats:YES block:^(NSTimer *t) { [me signal:@"tick" name:@"" value:0]; }];
}
- (void)invalidate {
  [_tick invalidate];
  nw_path_monitor_cancel(_monitor);
  [_api invalidateAndCancel];
  [_net invalidateAndCancel];
  dispatch_async(dispatch_get_main_queue(), ^{ [self->_places stopUpdatingLocation]; });
}
- (void)path:(nw_path_t)p {
  BOOL on = nw_path_get_status(p) == nw_path_status_satisfied, was = _online;
  _online = on;
  _network = !on ? @"Offline" : nw_path_uses_interface_type(p, nw_interface_type_wifi) ? @"Wi-Fi" : nw_path_uses_interface_type(p, nw_interface_type_cellular) ? @"Mobile data" : @"Online";
  if (on && !was) [self signal:@"online" name:@"" value:0];
}
- (void)signal:(NSString *)type name:(NSString *)name value:(double)value {
  if (_eventEmitterCallback) [self emitOnSignal:@{ @"type" : type, @"name" : name, @"value" : @(value) }];
}

#pragma mark - The device

- (facebook::react::ModuleConstants<JS::NativeQwick::Constants>)constantsToExport { return [self getConstants]; }
- (facebook::react::ModuleConstants<JS::NativeQwick::Constants>)getConstants {
  struct utsname u;
  uname(&u);
  NSBundle *b = NSBundle.mainBundle;
  return facebook::react::typedConstants<JS::NativeQwick::Constants>({
    .apiUrl = [b objectForInfoDictionaryKey:@"QwickApiUrl"],
    .appVersion = [b objectForInfoDictionaryKey:@"CFBundleShortVersionString"],
    .model = [NSString stringWithFormat:@"Apple %s", u.machine],
    .androidVersion = [NSString stringWithFormat:@"iOS %@", UIDevice.currentDevice.systemVersion],
  });
}
- (void)info:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  dispatch_async(dispatch_get_main_queue(), ^{
    UIDevice *d = UIDevice.currentDevice;
    NSNumber *free = [self->_ads resourceValuesForKeys:@[ NSURLVolumeAvailableCapacityForImportantUsageKey ] error:nil][NSURLVolumeAvailableCapacityForImportantUsageKey];
    CLLocation *l = self->_place;
    resolve(@{
      @"battery" : @(d.batteryLevel < 0 ? -1 : d.batteryLevel * 100),
      @"charging" : @(d.batteryState == UIDeviceBatteryStateCharging || d.batteryState == UIDeviceBatteryStateFull),
      @"network" : self->_network, @"online" : @(self->_online),
      @"lat" : @(l ? l.coordinate.latitude : 0), @"lng" : @(l ? l.coordinate.longitude : 0), @"locationAt" : @(l ? floor(l.timestamp.timeIntervalSince1970 * 1000) : 0),
      @"accuracy" : @(l ? l.horizontalAccuracy : 0), @"locationState" : [self placeState],
      @"freeBytes" : free ?: @0,
    });
  });
}
- (NSString *)uuid { return NSUUID.UUID.UUIDString.lowercaseString; }

#pragma mark - The server

- (void)post:(NSString *)url body:(NSString *)body key:(NSString *)key resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  NSURL *u = [NSURL URLWithString:url];
  if (!u) return reject(@"OFFLINE", @"Not an address", nil);
  NSMutableURLRequest *r = [NSMutableURLRequest requestWithURL:u];
  r.HTTPMethod = @"POST";
  r.HTTPBody = [body dataUsingEncoding:NSUTF8StringEncoding];
  [r setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
  [r setValue:@"1" forHTTPHeaderField:@"X-Qwick"];
  if (key.length) [r setValue:key forHTTPHeaderField:@"X-Tablet-Key"];
  [[_api dataTaskWithRequest:r completionHandler:^(NSData *data, NSURLResponse *a, NSError *e) {
    if (e || ![a isKindOfClass:NSHTTPURLResponse.class]) return reject(@"OFFLINE", e.localizedDescription ?: @"No answer", e);
    resolve(@{ @"status" : @(((NSHTTPURLResponse *)a).statusCode), @"body" : [[NSString alloc] initWithData:data ?: NSData.data encoding:NSUTF8StringEncoding] ?: @"" });
  }] resume];
}

- (void)get:(NSString *)url resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  NSURL *u = [NSURL URLWithString:url];
  if (!u) return reject(@"OFFLINE", @"Not an address", nil);
  NSURLRequest *r = [NSURLRequest requestWithURL:u cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:20];
  [[_api dataTaskWithRequest:r completionHandler:^(NSData *data, NSURLResponse *a, NSError *e) {
    if (e || ![a isKindOfClass:NSHTTPURLResponse.class]) return reject(@"OFFLINE", e.localizedDescription ?: @"No answer", e);
    resolve(@{ @"status" : @(((NSHTTPURLResponse *)a).statusCode), @"body" : [[NSString alloc] initWithData:data ?: NSData.data encoding:NSUTF8StringEncoding] ?: @"" });
  }] resume];
}

#pragma mark - Small files

static BOOL safe(NSString *n) { return [n rangeOfString:@"^[A-Za-z0-9_-]{1,64}$" options:NSRegularExpressionSearch].location != NSNotFound; }

- (void)read:(NSString *)name resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  dispatch_async(_disk, ^{ resolve((safe(name) ? [NSString stringWithContentsOfURL:[self->_state URLByAppendingPathComponent:name] encoding:NSUTF8StringEncoding error:nil] : nil) ?: @""); });
}
- (void)write:(NSString *)name text:(NSString *)text resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  dispatch_async(_disk, ^{
    NSError *e = nil;
    // Readable after the first unlock, so a sync behind a locked screen works too.
    if (safe(name) && [[text dataUsingEncoding:NSUTF8StringEncoding] writeToURL:[self->_state URLByAppendingPathComponent:name] options:NSDataWritingAtomic | NSDataWritingFileProtectionCompleteUntilFirstUserAuthentication error:&e]) resolve(nil);
    else reject(@"DISK", e.localizedDescription ?: @"Bad name", e);
  });
}

#pragma mark - Videos

/** Apple's player needs the ending to know what a file is. */
- (NSURL *)video:(NSString *)name { return [_ads URLByAppendingPathComponent:[name stringByAppendingString:@".mp4"]]; }
- (NSURL *)part:(NSString *)name { return [_ads URLByAppendingPathComponent:[name stringByAppendingString:@".part"]]; }
- (NSURL *)tag:(NSString *)name { return [_ads URLByAppendingPathComponent:[name stringByAppendingString:@".tag"]]; }

- (void)videos:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  dispatch_async(_disk, ^{
    NSMutableArray *found = [NSMutableArray new];
    for (NSString *f in [NSFileManager.defaultManager contentsOfDirectoryAtPath:self->_ads.path error:nil]) {
      if ([f hasSuffix:@".mp4"]) [found addObject:f.stringByDeletingPathExtension];
      else if ([f hasSuffix:@".part"]) [found addObject:f];
    }
    resolve(found);
  });
}
- (NSString *)videoUri:(NSString *)name { return safe(name) ? [self video:name].absoluteString : @""; }
- (void)removeVideo:(NSString *)name resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  dispatch_async(_disk, ^{
    if (safe(name)) for (NSURL *u in @[ [self video:name], [self part:name], [self tag:name] ]) [NSFileManager.defaultManager removeItemAtURL:u error:nil];
    resolve(nil);
  });
}
- (void)download:(NSString *)url name:(NSString *)name resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  dispatch_async(_disk, ^{
    NSURL *u = [NSURL URLWithString:url];
    if (!safe(name) || !([u.scheme.lowercaseString isEqual:@"https"] || [u.scheme.lowercaseString isEqual:@"http"])) return reject(@"NOT_VIDEO", @"Not a usable address", nil);
    NSMutableURLRequest *r = [NSMutableURLRequest requestWithURL:u];
    [r setValue:@"identity" forHTTPHeaderField:@"Accept-Encoding"];
    // Carry on only with the very same file: the tag proves it did not change meanwhile.
    NSString *tag = [NSString stringWithContentsOfURL:[self tag:name] encoding:NSUTF8StringEncoding error:nil];
    unsigned long long had = tag ? [[NSFileManager.defaultManager attributesOfItemAtPath:[self part:name].path error:nil] fileSize] : 0;
    if (had > 0) { [r setValue:[NSString stringWithFormat:@"bytes=%llu-", had] forHTTPHeaderField:@"Range"]; [r setValue:tag forHTTPHeaderField:@"If-Range"]; }
    QwickDownload *d = [QwickDownload new];
    d.name = name; d.done = (long long)had; d.size = -1; d.code = @"OFFLINE";
    __weak QwickDownload *own = d;
    d.end = ^(NSString *code, NSString *problem) {
      if (!code) return resolve(@((double)own.done));
      NSLog(@"Qwick: download of %@: %@ %@", name, code, problem);
      reject(code, problem, nil);
    };
    NSURLSessionDataTask *t = [self->_net dataTaskWithRequest:r];
    self->_running[@(t.taskIdentifier)] = d;
    [t resume];
  });
}
- (void)URLSession:(NSURLSession *)s dataTask:(NSURLSessionDataTask *)t didReceiveResponse:(NSURLResponse *)a completionHandler:(void (^)(NSURLSessionResponseDisposition))go {
  QwickDownload *d = _running[@(t.taskIdentifier)];
  NSHTTPURLResponse *h = (NSHTTPURLResponse *)a;
  NSFileManager *fm = NSFileManager.defaultManager;
  NSURL *part = [self part:d.name], *tag = [self tag:d.name];
  void (^stop)(NSString *, NSString *) = ^(NSString *code, NSString *problem) { d.code = code; d.problem = problem; go(NSURLSessionResponseCancel); };
  if (h.statusCode == 416) { [fm removeItemAtURL:part error:nil]; [fm removeItemAtURL:tag error:nil]; }
  if (h.statusCode < 200 || h.statusCode > 299) return stop(h.statusCode >= 500 ? @"OFFLINE" : @"HTTP", [NSString stringWithFormat:@"HTTP %ld", (long)h.statusCode]);
  NSString *type = h.MIMEType.lowercaseString ?: @"";
  if ([type hasPrefix:@"text/"] || [type hasPrefix:@"image/"] || [type containsString:@"mpegurl"] || [type hasSuffix:@"/json"]) return stop(@"NOT_VIDEO", type);
  BOOL more = h.statusCode == 206;
  if (!more) d.done = 0;
  d.size = a.expectedContentLength < 0 ? -1 : a.expectedContentLength + d.done;
  NSNumber *free = [_ads resourceValuesForKeys:@[ NSURLVolumeAvailableCapacityForImportantUsageKey ] error:nil][NSURLVolumeAvailableCapacityForImportantUsageKey];
  if (free && free.longLongValue < MAX(d.size - d.done, 0) + 200000000) return stop(@"NO_SPACE", @"No space");
  if (!more) {
    [fm removeItemAtURL:tag error:nil];
    [fm createFileAtPath:part.path contents:nil attributes:@{ NSFileProtectionKey : NSFileProtectionCompleteUntilFirstUserAuthentication }];
    NSString *mark = [h valueForHTTPHeaderField:@"ETag"];
    if (!mark || [mark hasPrefix:@"W/"]) mark = [h valueForHTTPHeaderField:@"Last-Modified"];
    if (mark && [[h valueForHTTPHeaderField:@"Accept-Ranges"] isEqual:@"bytes"]) [mark writeToURL:tag atomically:YES encoding:NSUTF8StringEncoding error:nil];
  }
  d.out = [NSFileHandle fileHandleForWritingToURL:part error:nil];
  if (!d.out || ![d.out seekToEndReturningOffset:nil error:nil]) return stop(@"NO_SPACE", @"Could not open the file");
  d.told = d.done;
  go(NSURLSessionResponseAllow);
}
- (void)URLSession:(NSURLSession *)s dataTask:(NSURLSessionDataTask *)t didReceiveData:(NSData *)data {
  QwickDownload *d = _running[@(t.taskIdentifier)];
  NSError *e = nil;
  if (![d.out writeData:data error:&e]) { d.code = @"NO_SPACE"; d.problem = e.localizedDescription; [t cancel]; return; }
  d.done += (long long)data.length;
  if (d.size > 0 && d.done - d.told > d.size / 50) { d.told = d.done; [self signal:@"progress" name:d.name value:(double)d.done / (double)d.size]; }
}
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)t didCompleteWithError:(NSError *)e {
  QwickDownload *d = _running[@(t.taskIdentifier)];
  if (!d) return;
  [_running removeObjectForKey:@(t.taskIdentifier)];
  [d.out synchronizeAndReturnError:nil];
  [d.out closeAndReturnError:nil];
  if (e || (d.size > 0 && d.done != d.size)) return d.end(d.code, d.problem ?: e.localizedDescription ?: @"It stopped early");
  NSFileManager *fm = NSFileManager.defaultManager;
  NSURL *file = [self video:d.name], *part = [self part:d.name];
  [fm removeItemAtURL:file error:nil];
  NSError *moved = nil;
  if (![fm moveItemAtURL:part toURL:file error:&moved]) return d.end(@"NO_SPACE", moved.localizedDescription);
  [fm removeItemAtURL:[self tag:d.name] error:nil];
  dispatch_queue_t disk = _disk;
  AVURLAsset *asset = [AVURLAsset assetWithURL:file];
  [asset loadTracksWithMediaType:AVMediaTypeVideo completionHandler:^(NSArray<AVAssetTrack *> *tracks, NSError *bad) {
    dispatch_async(disk, ^{
      if (tracks.count) return d.end(nil, nil);
      [fm removeItemAtURL:file error:nil];
      d.end(@"NOT_VIDEO", @"No video inside");
    });
  }];
}

#pragma mark - Permissions

static BOOL precise(CLLocationManager *m) { return m.accuracyAuthorization == CLAccuracyAuthorizationFullAccuracy; }
static BOOL located(CLLocationManager *m) { return m.authorizationStatus == kCLAuthorizationStatusAuthorizedWhenInUse || m.authorizationStatus == kCLAuthorizationStatusAuthorizedAlways; }

- (NSString *)placeState { return !_places || !located(_places) ? @"denied" : !precise(_places) ? @"rough" : _place ? @"ok" : @"searching"; }
- (void)locationManagerDidChangeAuthorization:(CLLocationManager *)m {
  if (located(m)) [m startUpdatingLocation];
  if (_asked && m.authorizationStatus != kCLAuthorizationStatusNotDetermined) { _asked(nil); _asked = nil; }
}
- (void)locationManager:(CLLocationManager *)m didUpdateLocations:(NSArray<CLLocation *> *)all {
  CLLocation *l = all.lastObject;
  if (l.horizontalAccuracy < 0) return;
  _place = l;
  // The panel hears at once about the first position, and at most twice a minute about a real move.
  if (!_told || (-_toldAt.timeIntervalSinceNow > 30 && ([l distanceFromLocation:_told] > 100 || l.horizontalAccuracy < _told.horizontalAccuracy / 3))) { _told = l; _toldAt = [NSDate date]; [self signal:@"place" name:@"" value:0]; }
}
- (void)locationManager:(CLLocationManager *)m didFailWithError:(NSError *)e { /* it keeps trying by itself */ }

- (void)access:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  // Apple has no switches for the other three.
  dispatch_async(dispatch_get_main_queue(), ^{ resolve(@{ @"location" : @(self->_places && located(self->_places) && precise(self->_places)), @"locationState" : [self placeState], @"overlay" : @YES, @"battery" : @YES, @"notifications" : @YES, @"home" : @YES, @"full" : @NO }); });
}
- (void)askAccess:(NSString *)what resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  dispatch_async(dispatch_get_main_queue(), ^{
    if ([what isEqual:@"location"] && self->_places.authorizationStatus == kCLAuthorizationStatusNotDetermined) {
      if (self->_asked) self->_asked(nil);
      self->_asked = resolve;
      [self->_places requestWhenInUseAuthorization];
      return;
    }
    // Asked before, or the Wi-Fi page: an app may only open its own page in the settings.
    [UIApplication.sharedApplication openURL:[NSURL URLWithString:UIApplicationOpenSettingsURLString] options:@{} completionHandler:^(BOOL ok) { resolve(nil); }];
  });
}

#pragma mark - Staying on

- (void)setAlwaysOn:(BOOL)on { dispatch_async(dispatch_get_main_queue(), ^{ UIApplication.sharedApplication.idleTimerDisabled = on; }); }
/* Only Guided Access, switched on by hand, can lock an iPad. */
- (void)setLocked:(BOOL)on {}
- (void)removeLock:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject { resolve(nil); }
- (void)leaveFor:(double)minutes { /* an iPhone or iPad app cannot leave by itself */ }

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:(const facebook::react::ObjCTurboModule::InitParams &)params {
  return std::make_shared<facebook::react::NativeQwickSpecJSI>(params);
}

@end
