// Gives a virtual machine a Retina display: a Tart VM's own is 1x when its host's is. Adds a 1440 x 900 display at 2x,
// makes it the main one, says "ready", and keeps it until it's stopped. `mac-vm up` builds and starts it.
//
// CGVirtualDisplay is private to CoreGraphics, so this can stop working in a new macOS. Never ship it in an app.
//
//   clang -fobjc-arc -framework Foundation -framework CoreGraphics -undefined dynamic_lookup retina-display.m
#import <CoreGraphics/CoreGraphics.h>
#import <Foundation/Foundation.h>

@interface CGVirtualDisplayDescriptor : NSObject
@property(strong) dispatch_queue_t queue;
@property(copy) NSString *name;
@property unsigned int maxPixelsWide, maxPixelsHigh, productID, vendorID, serialNum;
@property CGSize sizeInMillimeters;
@end

@interface CGVirtualDisplayMode : NSObject
- (instancetype)initWithWidth:(unsigned int)width height:(unsigned int)height refreshRate:(double)rate;
@end

@interface CGVirtualDisplaySettings : NSObject
@property unsigned int hiDPI;
@property(copy) NSArray<CGVirtualDisplayMode *> *modes;
@end

@interface CGVirtualDisplay : NSObject
@property(readonly) CGDirectDisplayID displayID;
- (instancetype)initWithDescriptor:(CGVirtualDisplayDescriptor *)descriptor;
- (BOOL)applySettings:(CGVirtualDisplaySettings *)settings;
@end

int main(void) {
    @autoreleasepool {
        CGVirtualDisplayDescriptor *descriptor = [NSClassFromString(@"CGVirtualDisplayDescriptor") new];
        descriptor.queue = dispatch_get_main_queue();
        descriptor.name = @"Screenshots";
        descriptor.maxPixelsWide = 2880;
        descriptor.maxPixelsHigh = 1800;
        descriptor.sizeInMillimeters = CGSizeMake(330, 206);
        descriptor.productID = 1;
        descriptor.vendorID = 1;
        descriptor.serialNum = 1;
        CGVirtualDisplay *display = [[NSClassFromString(@"CGVirtualDisplay") alloc] initWithDescriptor:descriptor];
        CGVirtualDisplaySettings *settings = [NSClassFromString(@"CGVirtualDisplaySettings") new];
        settings.hiDPI = 1;
        settings.modes = @[ [[NSClassFromString(@"CGVirtualDisplayMode") alloc] initWithWidth:1440 height:900 refreshRate:60] ];
        if (![display applySettings:settings]) {
            fprintf(stderr, "no virtual display\n");
            return 1;
        }
        CGDirectDisplayID old = CGMainDisplayID();
        sleep(2);
        CGDisplayConfigRef config;
        CGBeginDisplayConfiguration(&config);
        CGConfigureDisplayOrigin(config, display.displayID, 0, 0);
        CGConfigureDisplayOrigin(config, old, 1440, 0);
        CGError error = CGCompleteDisplayConfiguration(config, kCGConfigureForSession);
        CGDisplayModeRef mode = CGDisplayCopyDisplayMode(display.displayID);
        printf("ready: error %d, main %d, %zu points and %zu pixels wide\n", error, CGMainDisplayID() == display.displayID,
               CGDisplayModeGetWidth(mode), CGDisplayModeGetPixelWidth(mode));
        fflush(stdout);
        dispatch_main();
    }
}
